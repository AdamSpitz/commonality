// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import {Context} from "@openzeppelin/contracts/utils/Context.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IFundingMarket, IRefundableFundingMarket} from "./IFundingMarket.sol";

interface IPrimaryMarketFactory {
  function isDeployedPrimaryMarket(address primaryMarket) external view returns (bool);
}

/// @notice The reimbursement side of an assurance market, as receipt notes use it.
interface IReimbursementMarket {
  function reimbursementEarnedBy(uint256 shares) external view returns (uint256);
  function withdrawReimbursementTo(address to, uint256 amount) external;
  function redeemPoolSharesTo(address to, uint256 shares) external returns (uint256);
}

/**
 * @title DelegatableNotes
 * @notice Money a donor has set aside, optionally directed by one delegate.
 *
 * A note has a donor and at most one delegate. Whoever controls the note (the delegate if
 * there is one, otherwise the donor) can spend it. The donor can always take it back.
 *
 * Cash notes (ERC-20) can be split. Receipt notes (ERC-1155 receipts from a funding market)
 * never split: each receipt keeps one record of what it paid and what reimbursement it has
 * collected. Refunds, reimbursements, and redemptions come out as new cash notes with the
 * receipt's current donor, delegate, and spending rules.
 *
 * Token assumptions: standard ERC-20 settlement tokens (no fees, callbacks, or rebasing).
 * Deposits and pledge pulls still revert unless custody increases by the nominal amount, so a
 * fee-on-transfer or short transfer cannot open a note larger than the tokens received.
 *
 * Conservation, per payment token: donor wallets + note balances + amounts pulled by a market
 * (and unspent allowance, on the pledge walk) account for every unit. A split that does not
 * divide evenly reverts. Residuals stay on the source note. A scheduled deadline is the
 * timestamp stored at schedule time, not a later fine-list or payout lookup.
 */
// solhint-disable-next-line max-states-count
contract DelegatableNotes is Context, Ownable, ReentrancyGuard, ERC1155Holder {
  using SafeERC20 for IERC20;

  error MustSendETH();
  error ETHMustUseERC20Type();
  error AmountMustBeGreaterThanZero();
  error NoETHForERC20();
  error NoETHForERC1155();
  error NoteDoesNotExist();
  error NotDonor();
  error NotController();
  error NotDelegate();
  error NoteIsDelegated();
  error NoteNotDelegated();
  error ETHTransferFailed();
  error InvalidDelegationAmount();
  error CannotDelegateToZeroAddress();
  error CircularDelegationDetected();
  error InsufficientBalance();
  error ZeroAddress();
  error UnauthorizedMarket();
  error InvalidPaymentTokenForPurchase();
  error InvalidPaymentAmount();
  error InvalidPurchaseShares();
  error NoteIsNotReceiptToken();
  error ReceiptsStayWhole();
  error UnauthorizedRecurringPledgeRegistry();
  error RecurringPledgeRegistryAlreadySet();
  error NoReimbursementAvailable();
  error WrongPrimaryMarket();
  error SpendMustBeScheduled();
  error ScheduledSpendMustUseWholeNote(uint256 cost, uint256 noteAmount);
  error SpendAlreadyScheduled();
  error NoScheduledSpend();
  error StaleScheduledSpend();
  error SpendNotDue();
  error UnexpectedAmount();
  // solhint-disable-next-line max-states-count
  error SplitAmountMustBePartial();

  enum TokenType { ERC20, ERC1155 }

  struct Note {
    address donor;      // zero means the note does not exist
    address delegate;   // zero means the donor directs the note
    uint256 amount;
    address token;
    TokenType tokenType;
    uint256 tokenId;
  }

  struct PurchaseShare {
    uint256 noteId;
    uint256 shares;
  }

  /// @dev Only receipt notes have one. `contribution` is the receipt's scout shares in the market.
  struct ReimbursementClaim {
    address primaryMarket;
    uint256 contribution;
    uint256 withdrawn;
  }

  struct SpendPolicy {
    uint256 delay;
  }

  struct PendingSpend {
    address primaryMarket;
    address erc1155Contract;
    uint256 tokenId;
    uint256 count;
    uint256 scheduledAt;
    uint256 deadline;
    uint256 nonce;
    bool exists;
  }

  uint256 public nextNoteId = 1;
  uint256 public nextScheduleNonce = 1;
  mapping(uint256 => Note) public notes;
  mapping(uint256 => ReimbursementClaim) public reimbursementClaims;
  mapping(uint256 => SpendPolicy) public spendPolicies;
  mapping(uint256 => PendingSpend) public pendingSpends;
  /// @dev Set only while checking the saved purchase, and cleared before the market call.
  uint256 private executingNoteId;
  mapping(address => bool) public authorizedPrimaryMarketFactories;
  mapping(address => bool) private knownPrimaryMarketFactories;
  address public recurringPledgeRegistry;
  address[] public primaryMarketFactories;

  constructor(address _primaryMarketFactory) Ownable(msg.sender) {
    _setPrimaryMarketFactoryAuthorization(_primaryMarketFactory, true);
  }

  // ============ Events ============

  /// @notice A note came into existence. `delegate` is zero for an undelegated note.
  event NoteCreated(
    uint256 indexed noteId,
    address indexed donor,
    address indexed delegate,
    uint256 amount,
    address token,
    TokenType tokenType,
    uint256 tokenId
  );
  /// @notice Part of a cash note moved to `newNoteId` (whose NoteCreated says who controls it).
  event NoteSplit(uint256 indexed fromNoteId, uint256 indexed newNoteId, uint256 amount);
  /// @notice The donor gave an undelegated note to `delegate`, or replaced its delegate.
  event NoteDelegated(uint256 indexed noteId, address indexed delegate);
  /// @notice The note is undelegated again. `revoker` is the donor or the departing delegate.
  event NoteRevoked(uint256 indexed noteId, address indexed revoker);
  event FundsReclaimed(uint256 indexed noteId, address indexed donor, uint256 amount,
    address token, TokenType tokenType, uint256 tokenId);
  event RecurringPledgeRegistrySet(address indexed registry);

  event SpendDelaySet(uint256 indexed noteId, uint256 delay);
  event SpendScheduled(
    uint256 indexed noteId,
    uint256 indexed nonce,
    address indexed delegate,
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 count,
    uint256 amount,
    uint256 deadline
  );
  event SpendCancelled(uint256 indexed noteId, uint256 indexed nonce, address indexed caller);
  event SpendScheduleCleared(uint256 indexed noteId, uint256 indexed nonce);
  event SpendExecuted(uint256 indexed noteId, uint256 indexed nonce, address indexed caller, bool early);

  event NoteConsumed(uint256 indexed noteId, uint256 amountConsumed, uint256 remainingAmount, bool deleted);
  event ERC1155Purchased(
    address indexed buyer,
    address indexed erc1155Contract,
    uint256[] tokenIds,
    uint256[] counts,
    uint256 totalCost,
    uint256[] inputNoteIds,
    uint256[] outputNoteIds
  );
  /// @notice A whole receipt note from a failed market became a cash note.
  event RefundedIntoNote(
    address indexed caller,
    address indexed primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 refundValue,
    address paymentToken,
    uint256 inputNoteId,
    uint256 outputNoteId
  );
  /// @notice Earned reimbursement on a receipt became a cash note. The receipt stays.
  event ReimbursementClaimedIntoNote(
    address indexed caller,
    address indexed primaryMarket,
    uint256 indexed receiptNoteId,
    uint256 amount,
    uint256 reimbursementNoteId
  );
  /// @notice A released market paid out everything left on a receipt. The receipt is gone.
  event PoolPrincipalRedeemedIntoNote(address indexed caller, address indexed primaryMarket,
    uint256 indexed receiptNoteId, uint256 amount, uint256 outputNoteId);

  event PrimaryMarketFactoryAuthorizationSet(address indexed primaryMarketFactory, bool authorized);

  // ============ Primary Market Authorization ============

  /**
   * @notice Authorize or deauthorize a factory whose deployed contracts conform to IFundingMarket.
   * @dev New products plug in by deploying conforming primary markets through an authorized factory.
   */
  function setPrimaryMarketFactoryAuthorization(address primaryMarketFactory, bool authorized) external onlyOwner {
    _setPrimaryMarketFactoryAuthorization(primaryMarketFactory, authorized);
  }

  function primaryMarketFactoryCount() external view returns (uint256) {
    return primaryMarketFactories.length;
  }

  function isAuthorizedPrimaryMarket(address primaryMarket) public view returns (bool) {
    if (primaryMarket == address(0)) return false;
    uint256 factoryCount = primaryMarketFactories.length;
    for (uint256 i = 0; i < factoryCount; i++) {
      address factory = primaryMarketFactories[i];
      if (authorizedPrimaryMarketFactories[factory]
        && IPrimaryMarketFactory(factory).isDeployedPrimaryMarket(primaryMarket)) {
        return true;
      }
    }
    return false;
  }

  function _setPrimaryMarketFactoryAuthorization(address primaryMarketFactory, bool authorized) private {
    if (primaryMarketFactory == address(0)) revert ZeroAddress();
    if (authorizedPrimaryMarketFactories[primaryMarketFactory] == authorized) return;
    authorizedPrimaryMarketFactories[primaryMarketFactory] = authorized;
    if (!knownPrimaryMarketFactories[primaryMarketFactory]) {
      knownPrimaryMarketFactories[primaryMarketFactory] = true;
      primaryMarketFactories.push(primaryMarketFactory);
    }
    emit PrimaryMarketFactoryAuthorizationSet(primaryMarketFactory, authorized);
  }

  // ============ Who may act ============

  /// @notice The address that may spend the note: its delegate, or the donor if undelegated.
  function controllerOf(uint256 noteId) public view returns (address) {
    Note storage note = _existing(noteId);
    return note.delegate == address(0) ? note.donor : note.delegate;
  }

  function _existing(uint256 noteId) private view returns (Note storage note) {
    note = notes[noteId];
    if (note.donor == address(0)) revert NoteDoesNotExist();
  }

  function _requireDonor(uint256 noteId) private view returns (Note storage note) {
    note = _existing(noteId);
    if (note.donor != _msgSender()) revert NotDonor();
  }

  function _requireController(uint256 noteId) private view returns (Note storage note) {
    note = _existing(noteId);
    if (_msgSender() != (note.delegate == address(0) ? note.donor : note.delegate)) revert NotController();
  }

  function _requireDelegate(uint256 noteId) private view returns (Note storage note) {
    note = _existing(noteId);
    if (note.delegate == address(0) || note.delegate != _msgSender()) revert NotDelegate();
  }

  // ============ Creating notes ============

  function setRecurringPledgeRegistry(address registry) external onlyOwner {
    if (recurringPledgeRegistry != address(0)) revert RecurringPledgeRegistryAlreadySet();
    if (registry == address(0)) revert ZeroAddress();
    recurringPledgeRegistry = registry;
    emit RecurringPledgeRegistrySet(registry);
  }

  function createDelegatedNoteFor(
    address donor,
    address token,
    uint256 amount,
    address delegateTo,
    uint256 spendDelay
  ) external nonReentrant returns (uint256 noteId) {
    if (_msgSender() != recurringPledgeRegistry) revert UnauthorizedRecurringPledgeRegistry();
    if (donor == address(0) || token == address(0) || delegateTo == address(0)) revert ZeroAddress();
    if (amount == 0) revert AmountMustBeGreaterThanZero();
    if (donor == delegateTo) revert CircularDelegationDetected();

    // donor is supplied only by the trusted RecurringPledges registry, which stores
    // it as the pledge creator; arbitrary callers cannot pull funds.
    // slither-disable-next-line arbitrary-send-erc20
    _pullExact(donor, token, TokenType.ERC20, 0, amount);
    noteId = _mint(donor, delegateTo, amount, token, TokenType.ERC20, 0);
    _writeDelay(noteId, spendDelay);
  }

  /**
   * @notice Deposit tokens into a new undelegated note.
   * @dev For ETH, send value and set token to address(0). For ERC20, approve first.
   *      For ERC1155, set approval for all.
   */
  function deposit(
    address token,
    TokenType tokenType,
    uint256 tokenId,
    uint256 amount
  ) public payable nonReentrant returns (uint256 noteId) {
    address donor = _msgSender();
    if (token == address(0)) {
      if (msg.value == 0) revert MustSendETH();
      if (tokenType != TokenType.ERC20) revert ETHMustUseERC20Type();
      amount = msg.value;
      tokenId = 0;
    } else if (tokenType == TokenType.ERC20) {
      if (amount == 0) revert AmountMustBeGreaterThanZero();
      if (msg.value != 0) revert NoETHForERC20();
      tokenId = 0;
    } else {
      if (amount == 0) revert AmountMustBeGreaterThanZero();
      if (msg.value != 0) revert NoETHForERC1155();
    }

    if (token != address(0)) {
      _pullExact(donor, token, tokenType, tokenId, amount);
    }

    noteId = _mint(donor, address(0), amount, token, tokenType, tokenId);
  }

  /// @dev The note is credited only for tokens that actually arrive. A fee or a short transfer reverts.
  function _pullExact(
    address from,
    address token,
    TokenType tokenType,
    uint256 tokenId,
    uint256 amount
  ) private {
    if (tokenType == TokenType.ERC20) {
      uint256 beforeBalance = IERC20(token).balanceOf(address(this));
      IERC20(token).safeTransferFrom(from, address(this), amount);
      if (IERC20(token).balanceOf(address(this)) - beforeBalance != amount) revert UnexpectedAmount();
    } else {
      uint256 beforeBalance = IERC1155(token).balanceOf(address(this), tokenId);
      IERC1155(token).safeTransferFrom(from, address(this), tokenId, amount, "");
      if (IERC1155(token).balanceOf(address(this), tokenId) - beforeBalance != amount) revert UnexpectedAmount();
    }
  }

  function _mint(
    address donor,
    address delegateTo,
    uint256 amount,
    address token,
    TokenType tokenType,
    uint256 tokenId
  ) private returns (uint256 noteId) {
    noteId = nextNoteId++;
    notes[noteId] = Note({
      donor: donor,
      delegate: delegateTo,
      amount: amount,
      token: token,
      tokenType: tokenType,
      tokenId: tokenId
    });
    emit NoteCreated(noteId, donor, delegateTo, amount, token, tokenType, tokenId);
  }

  /// @dev Move `amount` of a cash note into a new note with the given controller and the same rules.
  function _splitCash(uint256 noteId, uint256 amount, address newDelegate) private returns (uint256 newNoteId) {
    Note storage note = notes[noteId];
    if (note.tokenType != TokenType.ERC20) revert ReceiptsStayWhole();
    if (amount == 0 || amount >= note.amount) revert SplitAmountMustBePartial();
    newNoteId = _mint(note.donor, newDelegate, amount, note.token, note.tokenType, note.tokenId);
    _copySpendPolicy(noteId, newNoteId, newDelegate);
    note.amount -= amount;
    emit NoteSplit(noteId, newNoteId, amount);
  }

  // ============ Reclaim ============

  /// @notice The donor withdraws an undelegated note to their wallet.
  // slither-disable-next-line arbitrary-send-eth
  function reclaimFunds(uint256 noteId) external nonReentrant {
    Note memory note = _requireDonor(noteId);
    if (note.delegate != address(0)) revert NoteIsDelegated();

    _deleteNote(noteId);

    if (note.tokenType == TokenType.ERC20) {
      if (note.token == address(0)) {
        // slither-disable-next-line low-level-calls
        (bool success, ) = payable(note.donor).call{value: note.amount}("");
        if (!success) revert ETHTransferFailed();
      } else {
        IERC20(note.token).safeTransfer(note.donor, note.amount);
      }
    } else {
      IERC1155(note.token).safeTransferFrom(address(this), note.donor, note.tokenId, note.amount, "");
    }

    emit FundsReclaimed(noteId, note.donor, note.amount, note.token, note.tokenType, note.tokenId);
  }

  // ============ Delegation ============

  /**
   * @notice The donor gives an undelegated note (or, for cash, part of it) to a delegate.
   * @return delegatedNoteId The note the delegate now controls: `noteId` for the whole note,
   *         otherwise a new note split off it.
   */
  function delegate(uint256 noteId, address delegateTo, uint256 amount)
    public nonReentrant returns (uint256 delegatedNoteId)
  {
    Note storage note = _requireDonor(noteId);
    if (note.delegate != address(0)) revert NoteIsDelegated();
    if (delegateTo == address(0)) revert CannotDelegateToZeroAddress();
    if (delegateTo == note.donor) revert CircularDelegationDetected();
    if (amount == 0 || amount > note.amount) revert InvalidDelegationAmount();

    if (amount < note.amount) return _splitCash(noteId, amount, delegateTo);
    note.delegate = delegateTo;
    emit NoteDelegated(noteId, delegateTo);
    return noteId;
  }

  function delegateWithDelay(uint256 noteId, address delegateTo, uint256 amount, uint256 delay)
    external returns (uint256 delegatedNoteId)
  {
    // slither-disable-next-line reentrancy-no-eth
    delegatedNoteId = delegate(noteId, delegateTo, amount);
    _setDelay(delegatedNoteId, delay);
  }

  /// @notice The donor hands a delegated note to a different delegate. Same note id.
  ///         Any scheduled spend is cleared; `newDelay` becomes the note's standing wait.
  function replaceDelegate(uint256 noteId, address newDelegate, uint256 newDelay) external nonReentrant {
    Note storage note = _requireDonor(noteId);
    if (note.delegate == address(0)) revert NoteNotDelegated();
    if (newDelegate == address(0)) revert CannotDelegateToZeroAddress();
    if (newDelegate == note.donor || newDelegate == note.delegate) revert CircularDelegationDetected();
    _clearPending(noteId);
    note.delegate = newDelegate;
    emit NoteDelegated(noteId, newDelegate);
    _setDelay(noteId, newDelay);
  }

  /// @notice The donor takes a note back, or the delegate gives it back.
  function revoke(uint256 noteId) external nonReentrant {
    _revoke(noteId);
  }

  /// @notice Revoke each note. A note that no longer exists is skipped.
  function revokeMany(uint256[] calldata noteIds) external nonReentrant {
    // slither-disable-next-line costly-loop
    for (uint256 i = 0; i < noteIds.length; i++) {
      if (notes[noteIds[i]].donor == address(0)) continue;
      _revoke(noteIds[i]);
    }
  }

  function _revoke(uint256 noteId) private {
    Note storage note = _existing(noteId);
    if (note.delegate == address(0)) revert NoteNotDelegated();
    address caller = _msgSender();
    if (caller != note.donor && caller != note.delegate) revert NotController();
    _clearPending(noteId);
    note.delegate = address(0);
    emit NoteRevoked(noteId, caller);
  }

  /// @notice The donor takes part of a delegated cash note back. The rest stays delegated.
  function partialTakeback(uint256 noteId, uint256 amount) external nonReentrant returns (uint256 sliceNoteId) {
    Note storage note = _requireDonor(noteId);
    if (note.delegate == address(0)) revert NoteNotDelegated();
    if (pendingSpends[noteId].exists) revert SpendAlreadyScheduled();
    return _splitCash(noteId, amount, address(0));
  }

  /// @notice Whoever controls a cash note splits it in two, same donor, delegate, and rules.
  function splitNote(uint256 noteId, uint256 amount) external nonReentrant returns (uint256 newNoteId) {
    Note storage note = _requireController(noteId);
    if (pendingSpends[noteId].exists) revert SpendAlreadyScheduled();
    return _splitCash(noteId, amount, note.delegate);
  }

  // ============ Spending rules (set by the donor) ============

  function setSpendDelay(uint256 noteId, uint256 delay) external {
    _requireDonor(noteId);
    _setDelay(noteId, delay);
  }

  /// @dev Writes the standing delay only. An already scheduled deadline stays where it is.
  function _setDelay(uint256 noteId, uint256 delay) private {
    spendPolicies[noteId].delay = delay;
    emit SpendDelaySet(noteId, delay);
  }

  // ============ Scheduled spends (delegate proposes, waits, donor can veto) ============

  function scheduleSpend(
    uint256 noteId,
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 count
  ) external nonReentrant {
    Note storage note = _requireDelegate(noteId);
    if (pendingSpends[noteId].exists) revert SpendAlreadyScheduled();
    if (count == 0) revert AmountMustBeGreaterThanZero();
    _requireScheduledSpendUsesWholeNote(primaryMarket, erc1155Contract, tokenId, count, note.amount);

    uint256 delay = spendPolicies[noteId].delay;
    if (delay == 0) {
      PurchaseShare[] memory shares = new PurchaseShare[](1);
      shares[0] = PurchaseShare({ noteId: noteId, shares: count });
      _purchaseFromPrimaryMarket(shares, primaryMarket, erc1155Contract, tokenId, count);
      return;
    }

    uint256 nonce = nextScheduleNonce++;
    uint256 deadline = block.timestamp + delay;
    pendingSpends[noteId] = PendingSpend({
      primaryMarket: primaryMarket,
      erc1155Contract: erc1155Contract,
      tokenId: tokenId,
      count: count,
      scheduledAt: block.timestamp,
      deadline: deadline,
      nonce: nonce,
      exists: true
    });
    emit SpendScheduled(
      noteId, nonce, note.delegate, primaryMarket, erc1155Contract, tokenId, count, note.amount, deadline
    );
  }

  /// @notice The donor or the current delegate cancels a scheduled spend.
  function cancelScheduledSpend(uint256 noteId) external nonReentrant {
    Note storage note = _existing(noteId);
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    address caller = _msgSender();
    if (caller != note.donor && caller != note.delegate) revert NotController();
    uint256 nonce = pending.nonce;
    delete pendingSpends[noteId];
    emit SpendCancelled(noteId, nonce, caller);
  }

  /// @notice The donor approves a scheduled spend without waiting.
  function approveScheduledSpend(uint256 noteId, uint256 expectedNonce) external nonReentrant {
    _requireDonor(noteId);
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    if (pending.nonce != expectedNonce) revert StaleScheduledSpend();
    _executePending(noteId, true);
  }

  /// @notice Anyone executes a scheduled spend once its wait is over.
  /// @dev Reverts when the spend is not due. It does not revise the deadline or return success.
  function executeScheduledSpend(uint256 noteId) external nonReentrant {
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    if (block.timestamp < pending.deadline) revert SpendNotDue();
    _executePending(noteId, false);
  }

  // Only approveScheduledSpend and executeScheduledSpend call this, and both are nonReentrant.
  // slither-disable-next-line reentrancy-no-eth
  function _executePending(uint256 noteId, bool early) private {
    PendingSpend memory pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    _requireScheduledSpendUsesWholeNote(
      pending.primaryMarket, pending.erc1155Contract, pending.tokenId, pending.count, notes[noteId].amount);
    PurchaseShare[] memory shares = new PurchaseShare[](1);
    shares[0] = PurchaseShare({ noteId: noteId, shares: pending.count });
    // Pending stays until the saved purchase is checked. A revert restores it.
    executingNoteId = noteId;
    _purchaseFromPrimaryMarket(shares, pending.primaryMarket, pending.erc1155Contract, pending.tokenId, pending.count);
    executingNoteId = 0;
    delete pendingSpends[noteId];
    emit SpendExecuted(noteId, pending.nonce, _msgSender(), early);
  }

  function _requireScheduledSpendUsesWholeNote(
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 count,
    uint256 noteAmount
  ) private view {
    uint256[] memory tokenIds = new uint256[](1);
    uint256[] memory counts = new uint256[](1);
    tokenIds[0] = tokenId;
    counts[0] = count;
    uint256 cost = IFundingMarket(primaryMarket).erc1155TotalCost(erc1155Contract, tokenIds, counts);
    if (cost != noteAmount) revert ScheduledSpendMustUseWholeNote(cost, noteAmount);
  }

  function _clearPending(uint256 noteId) private {
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) return;
    uint256 nonce = pending.nonce;
    delete pendingSpends[noteId];
    emit SpendScheduleCleared(noteId, nonce);
  }

  /// @notice The deadline stored when the spend was scheduled. Later delay edits do not move it.
  function effectivePendingSpendDeadline(uint256 noteId) public view returns (uint256) {
    PendingSpend storage pending = pendingSpends[noteId];
    return pending.exists ? pending.deadline : 0;
  }

  // ============ Policy storage helpers ============

  function _writeDelay(uint256 noteId, uint256 delay) private {
    spendPolicies[noteId].delay = delay;
    emit SpendDelaySet(noteId, delay);
  }

  function _copySpendPolicy(uint256 fromNoteId, uint256 toNoteId, address) private {
    _writeDelay(toNoteId, spendPolicies[fromNoteId].delay);
  }

  function _deleteNote(uint256 noteId) private {
    // A receipt can carry a scheduled spend. Refund and redeem close the note
    // through here; leave the schedule and it cannot be cancelled.
    _clearPending(noteId);
    delete notes[noteId];
    delete reimbursementClaims[noteId];
    delete spendPolicies[noteId];
  }

  // ============ Purchases ============

  /**
   * @notice Buy one ERC1155 token id from a primary market, paying from one or more cash notes.
   * @param purchaseShares Per-note receipt counts. The sum must equal `count`, and each note
   *        pays exactly its share of the cost. Each paying note gets its own receipt note.
   */
  // slither-disable-next-line arbitrary-send-eth
  function purchaseFromPrimaryMarket(
    PurchaseShare[] calldata purchaseShares,
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 count
  ) external nonReentrant {
    _purchaseFromPrimaryMarket(purchaseShares, primaryMarket, erc1155Contract, tokenId, count);
  }

  function _purchaseFromPrimaryMarket(
    PurchaseShare[] memory purchaseShares,
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 count
  ) private {
    // Zero-amount guards, not balance or timestamp checks.
    // slither-disable-next-line incorrect-equality
    if (count == 0 || purchaseShares.length == 0) revert AmountMustBeGreaterThanZero();
    if (!isAuthorizedPrimaryMarket(primaryMarket)) revert UnauthorizedMarket();

    address paymentToken = IFundingMarket(primaryMarket).paymentToken();
    uint256[] memory tokenIds = new uint256[](1);
    uint256[] memory counts = new uint256[](1);
    tokenIds[0] = tokenId;
    counts[0] = count;
    uint256 cost = IFundingMarket(primaryMarket).erc1155TotalCost(erc1155Contract, tokenIds, counts);
    // slither-disable-next-line incorrect-equality
    if (cost == 0) revert AmountMustBeGreaterThanZero();
    if (executingNoteId != 0) {
      _requireSavedPurchase(executingNoteId, primaryMarket, erc1155Contract, tokenId, count);
    }

    uint256[] memory inputNoteIds = new uint256[](purchaseShares.length);
    uint256[] memory outputNoteIds = new uint256[](purchaseShares.length);
    uint256 totalShares = 0;
    uint256 totalSpent = 0;
    for (uint256 i = 0; i < purchaseShares.length; i++) {
      uint256 noteId = purchaseShares[i].noteId;
      uint256 shares = purchaseShares[i].shares;
      uint256 spent = _spendFromNote(noteId, shares, cost, count, paymentToken, primaryMarket);
      inputNoteIds[i] = noteId;
      outputNoteIds[i] = _mintReceipt(noteId, primaryMarket, erc1155Contract, tokenId, shares, spent);
      totalShares += shares;
      totalSpent += spent;
      _consume(noteId, spent);
    }
    if (totalShares != count) revert InvalidPurchaseShares();
    if (totalSpent != cost) revert InvalidPaymentAmount();

    // Clear before the market call so a callback cannot reuse this authorization.
    executingNoteId = 0;
    IERC20(paymentToken).forceApprove(primaryMarket, cost);
    IFundingMarket(primaryMarket).buyERC1155(address(this), erc1155Contract, tokenIds, counts, "");
    IERC20(paymentToken).forceApprove(primaryMarket, 0);

    emit ERC1155Purchased(_msgSender(), erc1155Contract, tokenIds, counts, cost, inputNoteIds, outputNoteIds);
  }

  /// @dev The saved purchase is the only spend a scheduled execution may authorize.
  function _requireSavedPurchase(
    uint256 noteId,
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 count
  ) private view {
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists
      || pending.primaryMarket != primaryMarket
      || pending.erc1155Contract != erc1155Contract
      || pending.tokenId != tokenId
      || pending.count != count) revert NoScheduledSpend();
  }

  /// @dev Checks one paying note and returns its exact share of the cost.
  function _spendFromNote(
    uint256 noteId,
    uint256 shares,
    uint256 cost,
    uint256 count,
    address paymentToken,
    address primaryMarket
  ) private view returns (uint256 spent) {
    // slither-disable-next-line incorrect-equality
    if (shares == 0) revert InvalidPurchaseShares();
    Note storage note = _existing(noteId);
    // Note ids start at 1. The id is cleared before the market call.
    // slither-disable-next-line incorrect-equality
    if (executingNoteId != 0 && noteId == executingNoteId) {
      if (pendingSpends[noteId].primaryMarket != primaryMarket || shares != pendingSpends[noteId].count) {
        revert NoScheduledSpend();
      }
    } else {
      if (pendingSpends[noteId].exists) revert SpendAlreadyScheduled();
      if (_msgSender() != (note.delegate == address(0) ? note.donor : note.delegate)) revert NotController();
      if (note.delegate != address(0) && spendPolicies[noteId].delay != 0) revert SpendMustBeScheduled();
    }
    if (note.tokenType != TokenType.ERC20 || note.token != paymentToken) revert InvalidPaymentTokenForPurchase();
    // Reject a share split that would not divide the cost exactly, so nothing rounds.
    // slither-disable-next-line weak-prng
    if ((cost * shares) % count != 0) revert InvalidPaymentAmount();
    spent = cost * shares / count;
    if (note.amount < spent) revert InsufficientBalance();
  }

  function _mintReceipt(
    uint256 fromNoteId,
    address primaryMarket,
    address erc1155Contract,
    uint256 tokenId,
    uint256 shares,
    uint256 contribution
  ) private returns (uint256 receiptNoteId) {
    Note storage from = notes[fromNoteId];
    receiptNoteId = _mint(from.donor, from.delegate, shares, erc1155Contract, TokenType.ERC1155, tokenId);
    _copySpendPolicy(fromNoteId, receiptNoteId, from.delegate);
    reimbursementClaims[receiptNoteId] = ReimbursementClaim(primaryMarket, contribution, 0);
  }

  function _consume(uint256 noteId, uint256 spent) private {
    uint256 remaining = notes[noteId].amount - spent;
    // Exact ledger value after a checked subtraction, not a balance snapshot.
    // slither-disable-next-line incorrect-equality
    bool deleted = remaining == 0;
    if (deleted) _deleteNote(noteId);
    else notes[noteId].amount = remaining;
    emit NoteConsumed(noteId, spent, remaining, deleted);
  }

  // ============ Money back from a market ============

  /**
   * @notice A failed market refunds a whole receipt note. The money comes back as a new cash
   *         note with the receipt's donor, delegate, and spending rules.
   */
  // slither-disable-next-line reentrancy-no-eth
  function refundIntoNote(uint256 noteId, address primaryMarket) external nonReentrant returns (uint256 refundNoteId) {
    if (!isAuthorizedPrimaryMarket(primaryMarket)) revert UnauthorizedMarket();
    Note memory receipt = _requireReceiptController(noteId, primaryMarket);

    (address paymentToken, uint256 refundValue) = _refundReceipt(
      primaryMarket, receipt.token, receipt.tokenId, receipt.amount);

    refundNoteId = _cashFromReceipt(noteId, refundValue, paymentToken);
    _consume(noteId, receipt.amount);
    emit RefundedIntoNote(_msgSender(), primaryMarket, receipt.token, receipt.tokenId, refundValue,
      paymentToken, noteId, refundNoteId);
  }

  /// @notice Reimbursement this receipt has earned and not yet collected.
  /// @dev Earnings are a market view. A later change in that view can fall below what this
  ///      receipt already collected. Saturate instead of reverting: a revert here would also
  ///      block redeeming principal.
  function claimableReimbursement(uint256 receiptNoteId) public view returns (uint256) {
    ReimbursementClaim storage claim = reimbursementClaims[receiptNoteId];
    if (claim.primaryMarket == address(0)) return 0;
    uint256 earned = IReimbursementMarket(claim.primaryMarket).reimbursementEarnedBy(claim.contribution);
    if (earned <= claim.withdrawn) return 0;
    return earned - claim.withdrawn;
  }

  /**
   * @notice Collect this receipt's earned reimbursement as a new cash note with the receipt's
   *         donor, delegate, and spending rules. The receipt stays, for later reimbursements.
   */
  // nonReentrant. withdrawn is recorded before the market pays, so a second claim in the same call sees it.
  // slither-disable-next-line reentrancy-no-eth
  function claimReimbursementIntoNote(uint256 receiptNoteId, address primaryMarket)
    external nonReentrant returns (uint256 reimbursementNoteId)
  {
    _requireReceiptController(receiptNoteId, primaryMarket);
    uint256 amount = claimableReimbursement(receiptNoteId);
    if (amount == 0) revert NoReimbursementAvailable();
    reimbursementClaims[receiptNoteId].withdrawn += amount;

    (address paymentToken, uint256 received) = _withdrawReimbursement(primaryMarket, amount);

    reimbursementNoteId = _cashFromReceipt(receiptNoteId, received, paymentToken);
    emit ReimbursementClaimedIntoNote(_msgSender(), primaryMarket, receiptNoteId, received, reimbursementNoteId);
  }

  /**
   * @notice After a market releases its pot, take everything left on a receipt: the part of
   *         the contribution not yet reimbursed, plus any earned reimbursement not yet collected.
   *         The receipt note is closed.
   */
  // slither-disable-next-line reentrancy-no-eth
  function redeemPoolIntoNote(uint256 receiptNoteId, address primaryMarket)
    external nonReentrant returns (uint256 outputNoteId)
  {
    Note memory receipt = _requireReceiptController(receiptNoteId, primaryMarket);
    uint256 earned = claimableReimbursement(receiptNoteId);
    uint256 contribution = reimbursementClaims[receiptNoteId].contribution;
    reimbursementClaims[receiptNoteId].withdrawn += earned;

    // Both legs must pay the same token. Adding two balance deltas is only meaningful then.
    // A zero total is a real settlement when the receipt was already fully reimbursed: the
    // market redeems the shares and pays nothing more. An authorized market that still owes
    // principal and pays nothing is not a supported pool; this contract does not invent a quote.
    address paymentToken = IFundingMarket(primaryMarket).paymentToken();
    (address redeemedToken, uint256 received) = _redeemPrincipal(primaryMarket, contribution);
    if (redeemedToken != paymentToken) revert UnexpectedAmount();
    if (earned != 0) {
      (address reimbursedToken, uint256 reimbursed) = _withdrawReimbursement(primaryMarket, earned);
      if (reimbursedToken != paymentToken) revert UnexpectedAmount();
      received += reimbursed;
    }

    outputNoteId = _cashFromReceipt(receiptNoteId, received, paymentToken);
    // The receipt tokens stay in custody; the market has no use for them after release.
    _consume(receiptNoteId, receipt.amount);
    emit PoolPrincipalRedeemedIntoNote(_msgSender(), primaryMarket, receiptNoteId, received, outputNoteId);
  }

  function _requireReceiptController(uint256 noteId, address market) private view returns (Note storage note) {
    note = _requireController(noteId);
    if (note.tokenType != TokenType.ERC1155) revert NoteIsNotReceiptToken();
    if (market == address(0) || reimbursementClaims[noteId].primaryMarket != market) revert WrongPrimaryMarket();
  }

  function _cashFromReceipt(uint256 receiptNoteId, uint256 amount, address paymentToken)
    private returns (uint256 cashNoteId)
  {
    Note storage receipt = notes[receiptNoteId];
    cashNoteId = _mint(receipt.donor, receipt.delegate, amount, paymentToken, TokenType.ERC20, 0);
    _copySpendPolicy(receiptNoteId, cashNoteId, receipt.delegate);
  }

  function _refundReceipt(address market, address receipt, uint256 id, uint256 count)
    private returns (address token, uint256 received)
  {
    token = IFundingMarket(market).paymentToken();
    uint256 beforeBalance = IERC20(token).balanceOf(address(this));
    uint256[] memory ids = new uint256[](1);
    uint256[] memory counts = new uint256[](1);
    ids[0] = id;
    counts[0] = count;
    uint256 beforeShares = IERC1155(receipt).balanceOf(address(this), id);
    IERC1155(receipt).setApprovalForAll(market, true);
    IRefundableFundingMarket(market).refundERC1155(address(this), receipt, ids, counts, "");
    IERC1155(receipt).setApprovalForAll(market, false);
    // The cash delta is not enough: a market can pay (or pay nothing) and leave the receipt.
    // The shares must actually leave custody, or the note would be deleted while the token remains.
    uint256 afterShares = IERC1155(receipt).balanceOf(address(this), id);
    if (afterShares > beforeShares || beforeShares - afterShares != count) revert UnexpectedAmount();
    received = IERC20(token).balanceOf(address(this)) - beforeBalance;
  }

  /// @dev Callers commit their accounting first and are nonReentrant, so the
  ///      balance delta is not an open reentrancy window.
  function _withdrawReimbursement(address market, uint256 amount)
    private returns (address token, uint256 received)
  {
    token = IFundingMarket(market).paymentToken();
    uint256 beforeBalance = IERC20(token).balanceOf(address(this));
    // slither-disable-next-line reentrancy-balance
    IReimbursementMarket(market).withdrawReimbursementTo(address(this), amount);
    received = IERC20(token).balanceOf(address(this)) - beforeBalance;
    if (received != amount) revert UnexpectedAmount();
  }

  function _redeemPrincipal(address market, uint256 shares)
    private returns (address token, uint256 received)
  {
    token = IFundingMarket(market).paymentToken();
    uint256 beforeBalance = IERC20(token).balanceOf(address(this));
    // The returned amount is not the source of truth; the balance delta is.
    // slither-disable-next-line reentrancy-balance,unused-return
    IReimbursementMarket(market).redeemPoolSharesTo(address(this), shares);
    received = IERC20(token).balanceOf(address(this)) - beforeBalance;
  }
}
