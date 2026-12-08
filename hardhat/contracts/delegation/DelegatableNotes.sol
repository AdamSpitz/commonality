// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import {Context} from "@openzeppelin/contracts/utils/Context.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {IFundingMarket} from "./IFundingMarket.sol";
import {ReceiptMarketCalls, IReimbursementMarket} from "./ReceiptMarketCalls.sol";
import {SpendRouteVerifier} from "./SpendRouteVerifier.sol";

interface IPrimaryMarketFactory {
  function isDeployedPrimaryMarket(address primaryMarket) external view returns (bool);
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
  error SpendNotDue();
  error SpendPaused();
  error NotSpendFlagger();
  error UnsuspiciousDelayExceedsStanding();
  error FlaggerCannotBeDelegate();
  error FlaggerCannotBeMarket();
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
    uint256 unsuspiciousDelay;
    bool strictMode;
  }

  struct PendingSpend {
    address primaryMarket;
    address erc1155Contract;
    uint256 tokenId;
    uint256 count;
    uint256 scheduledAt;
    uint256 deadline;
    uint256 nonce;
    bool paused;
    bool exists;
  }

  uint8 public constant CLASS_UNMARKED = 0;
  uint8 public constant CLASS_UNSUSPICIOUS = 1;

  uint256 public nextNoteId = 1;
  uint256 public nextScheduleNonce = 1;
  mapping(uint256 => Note) public notes;
  mapping(uint256 => ReimbursementClaim) public reimbursementClaims;
  ReceiptMarketCalls private immutable marketCalls = new ReceiptMarketCalls();
  SpendRouteVerifier private immutable spendRouteVerifier = new SpendRouteVerifier();
  mapping(uint256 => SpendPolicy) public spendPolicies;
  mapping(uint256 => PendingSpend) public pendingSpends;
  // Standing-delay edits affect future schedules only, including an implicit U clamp.
  mapping(uint256 => SpendPolicy) private pendingPolicies;
  mapping(uint256 => mapping(bytes32 => bool)) public fineListed;
  mapping(uint256 => bytes32[]) private fineListIds;
  mapping(uint256 => mapping(address => bool)) public isSpendFlagger;
  mapping(uint256 => address[]) private spendFlaggerList;
  bool private scheduledExecution;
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
  event UnsuspiciousDelaySet(uint256 indexed noteId, uint256 delay);
  event FineListSet(uint256 indexed noteId, bytes32 indexed beneficiaryId, bool allowed);
  event SpendClassResolved(uint256 indexed noteId, uint8 class, bytes32 beneficiaryId);
  event SpendDeadlineRevised(uint256 indexed noteId, uint256 indexed nonce, uint256 deadline);
  event StrictModeSet(uint256 indexed noteId, bool enabled);
  event SpendFlaggerSet(uint256 indexed noteId, address indexed flagger, bool allowed);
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
  event SpendFlagged(uint256 indexed noteId, uint256 indexed nonce, address indexed flagger, bool paused);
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
    uint256 spendDelay,
    uint256 unsuspiciousDelay,
    bool strictMode,
    address[] calldata flaggers,
    bytes32[] calldata fineIds
  ) external nonReentrant returns (uint256 noteId) {
    if (_msgSender() != recurringPledgeRegistry) revert UnauthorizedRecurringPledgeRegistry();
    if (donor == address(0) || token == address(0) || delegateTo == address(0)) revert ZeroAddress();
    if (amount == 0) revert AmountMustBeGreaterThanZero();
    if (donor == delegateTo) revert CircularDelegationDetected();
    if (unsuspiciousDelay > spendDelay) revert UnsuspiciousDelayExceedsStanding();

    noteId = _mint(donor, delegateTo, amount, token, TokenType.ERC20, 0);
    _writePolicy(noteId, spendDelay, unsuspiciousDelay, strictMode, flaggers, delegateTo);
    _includeFineIds(noteId, fineIds);

    // donor is supplied only by the trusted RecurringPledges registry, which stores
    // it as the pledge creator; arbitrary callers cannot pull funds.
    // slither-disable-next-line arbitrary-send-erc20
    IERC20(token).safeTransferFrom(donor, address(this), amount);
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

    noteId = _mint(donor, address(0), amount, token, tokenType, tokenId);

    if (token != address(0)) {
      if (tokenType == TokenType.ERC20) {
        IERC20(token).safeTransferFrom(donor, address(this), amount);
      } else {
        IERC1155(token).safeTransferFrom(donor, address(this), tokenId, amount, "");
      }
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
    _removeFlagger(noteId, delegateTo);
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
    _removeFlagger(noteId, newDelegate);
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

  function _setDelay(uint256 noteId, uint256 delay) private {
    spendPolicies[noteId].delay = delay;
    if (spendPolicies[noteId].unsuspiciousDelay > delay) {
      spendPolicies[noteId].unsuspiciousDelay = delay;
      emit UnsuspiciousDelaySet(noteId, delay);
    }
    emit SpendDelaySet(noteId, delay);
  }

  function setUnsuspiciousDelay(uint256 noteId, uint256 delay) external {
    _requireDonor(noteId);
    if (delay > spendPolicies[noteId].delay) revert UnsuspiciousDelayExceedsStanding();
    spendPolicies[noteId].unsuspiciousDelay = delay;
    pendingPolicies[noteId].unsuspiciousDelay = delay;
    emit UnsuspiciousDelaySet(noteId, delay);
    _revisePending(noteId);
  }

  function setFineListed(uint256 noteId, bytes32 beneficiaryId, bool allowed) external {
    _requireDonor(noteId);
    if (beneficiaryId == bytes32(0)) revert ZeroAddress();
    if (allowed != fineListed[noteId][beneficiaryId]) {
      fineListed[noteId][beneficiaryId] = allowed;
      if (allowed) fineListIds[noteId].push(beneficiaryId);
      else _removeBytes32(fineListIds[noteId], beneficiaryId);
    }
    emit FineListSet(noteId, beneficiaryId, allowed);
    _revisePending(noteId);
  }

  function fineList(uint256 noteId) external view returns (bytes32[] memory) {
    return fineListIds[noteId];
  }

  /// @notice The delay and class a delegate spend of `primaryMarket` would use now.
  function effectiveSpendDelay(uint256 noteId, address primaryMarket)
    external view returns (uint256 delay, uint8 class)
  {
    return _classification(noteId, primaryMarket);
  }

  function setStrictMode(uint256 noteId, bool enabled) external {
    _requireDonor(noteId);
    spendPolicies[noteId].strictMode = enabled;
    emit StrictModeSet(noteId, enabled);
  }

  function setSpendFlagger(uint256 noteId, address flagger, bool allowed) external {
    Note storage note = _requireDonor(noteId);
    if (flagger == address(0)) revert ZeroAddress();
    if (allowed && flagger == note.delegate) revert FlaggerCannotBeDelegate();
    if (allowed != isSpendFlagger[noteId][flagger]) {
      isSpendFlagger[noteId][flagger] = allowed;
      if (allowed) spendFlaggerList[noteId].push(flagger);
      else _removeAddress(spendFlaggerList[noteId], flagger);
    }
    emit SpendFlaggerSet(noteId, flagger, allowed);
  }

  function spendFlaggers(uint256 noteId) external view returns (address[] memory) {
    return spendFlaggerList[noteId];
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

    (uint256 delay, uint8 class) = _classification(noteId, primaryMarket);
    if (delay == 0) {
      PurchaseShare[] memory shares = new PurchaseShare[](1);
      shares[0] = PurchaseShare({ noteId: noteId, shares: count });
      _purchaseFromPrimaryMarket(shares, primaryMarket, erc1155Contract, tokenId, count);
      return;
    }

    uint256 nonce = nextScheduleNonce++;
    pendingPolicies[noteId] = spendPolicies[noteId];
    uint256 deadline = block.timestamp + delay;
    pendingSpends[noteId] = PendingSpend({
      primaryMarket: primaryMarket,
      erc1155Contract: erc1155Contract,
      tokenId: tokenId,
      count: count,
      scheduledAt: block.timestamp,
      deadline: deadline,
      nonce: nonce,
      paused: false,
      exists: true
    });
    emit SpendClassResolved(noteId, class, _routeBeneficiaryId(primaryMarket));
    emit SpendScheduled(
      noteId, nonce, note.delegate, primaryMarket, erc1155Contract, tokenId, count, note.amount, deadline
    );
  }

  /// @notice The donor or the delegate cancels a scheduled spend. A paused spend is the donor's call.
  function cancelScheduledSpend(uint256 noteId) external nonReentrant {
    Note storage note = _existing(noteId);
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    address caller = _msgSender();
    bool isDonor = caller == note.donor;
    if (!isDonor && caller != note.delegate) revert NotController();
    if (!isDonor && pending.paused) revert SpendPaused();
    uint256 nonce = pending.nonce;
    delete pendingSpends[noteId];
    delete pendingPolicies[noteId];
    emit SpendCancelled(noteId, nonce, caller);
  }

  /// @notice The donor approves a scheduled spend without waiting.
  function approveScheduledSpend(uint256 noteId) external nonReentrant {
    _requireDonor(noteId);
    _executePending(noteId, true);
  }

  /// @notice Anyone executes a scheduled spend once its wait is over.
  function executeScheduledSpend(uint256 noteId) external nonReentrant {
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    if (pending.paused) revert SpendPaused();
    uint256 previousDeadline = pending.deadline;
    _revisePending(noteId);
    if (block.timestamp < pending.deadline) {
      // A class change that pushes the deadline back out has to persist.
      // Reverting would roll that revision back.
      if (pending.deadline != previousDeadline) return;
      revert SpendNotDue();
    }
    _executePending(noteId, false);
  }

  function flagScheduledSpend(uint256 noteId) external {
    Note storage note = _existing(noteId);
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    address caller = _msgSender();
    if (!isSpendFlagger[noteId][caller]) revert NotSpendFlagger();
    if (caller == note.delegate) revert FlaggerCannotBeDelegate();
    if (caller == pending.primaryMarket) revert FlaggerCannotBeMarket();
    bool pause = spendPolicies[noteId].strictMode;
    if (pause) pending.paused = true;
    emit SpendFlagged(noteId, pending.nonce, caller, pause);
  }

  function _executePending(uint256 noteId, bool early) private {
    PendingSpend memory pending = pendingSpends[noteId];
    if (!pending.exists) revert NoScheduledSpend();
    _requireScheduledSpendUsesWholeNote(
      pending.primaryMarket, pending.erc1155Contract, pending.tokenId, pending.count, notes[noteId].amount);
    (, uint8 class) = _classification(noteId, pending.primaryMarket);
    emit SpendClassResolved(noteId, class, _routeBeneficiaryId(pending.primaryMarket));
    delete pendingSpends[noteId];
    delete pendingPolicies[noteId];
    scheduledExecution = true;
    PurchaseShare[] memory shares = new PurchaseShare[](1);
    shares[0] = PurchaseShare({ noteId: noteId, shares: pending.count });
    _purchaseFromPrimaryMarket(shares, pending.primaryMarket, pending.erc1155Contract, pending.tokenId, pending.count);
    scheduledExecution = false;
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
    delete pendingPolicies[noteId];
    emit SpendScheduleCleared(noteId, nonce);
  }

  function _revisePending(uint256 noteId) private {
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) return;
    uint256 deadline = effectivePendingSpendDeadline(noteId);
    if (deadline == pending.deadline) return;
    pending.deadline = deadline;
    (, uint8 class) = _classification(noteId, pending.primaryMarket);
    emit SpendDeadlineRevised(noteId, pending.nonce, deadline);
    emit SpendClassResolved(noteId, class, _routeBeneficiaryId(pending.primaryMarket));
  }

  /// @notice Deadline from the waits copied at schedule time. A later normal wait does not apply,
  ///         even if the spend loses its short-wait match.
  function effectivePendingSpendDeadline(uint256 noteId) public view returns (uint256) {
    PendingSpend storage pending = pendingSpends[noteId];
    if (!pending.exists) return 0;
    (, uint8 class) = _classification(noteId, pending.primaryMarket);
    uint256 delay = class == CLASS_UNSUSPICIOUS
      ? pendingPolicies[noteId].unsuspiciousDelay
      : pendingPolicies[noteId].delay;
    return pending.scheduledAt + delay;
  }

  function _classification(uint256 noteId, address market) private view returns (uint256 delay, uint8 class) {
    delay = spendPolicies[noteId].delay;
    class = CLASS_UNMARKED;
    bytes32 id = spendRouteVerifier.verifiedBeneficiaryId(market);
    // bytes32(0) is the verifier's unset-id sentinel, not a balance.
    // slither-disable-next-line incorrect-equality
    if (id == bytes32(0)) return (delay, class);
    if (!fineListed[noteId][id]) return (delay, class);
    return (spendPolicies[noteId].unsuspiciousDelay, CLASS_UNSUSPICIOUS);
  }

  function _routeBeneficiaryId(address market) private view returns (bytes32 id) {
    return spendRouteVerifier.beneficiaryId(market);
  }

  // ============ Policy storage helpers ============

  function _writePolicy(
    uint256 noteId,
    uint256 delay,
    uint256 unsuspiciousDelay,
    bool strictMode,
    address[] memory flaggers,
    address delegateTo
  ) private {
    spendPolicies[noteId] = SpendPolicy(delay, unsuspiciousDelay, strictMode);
    emit SpendDelaySet(noteId, delay);
    emit UnsuspiciousDelaySet(noteId, unsuspiciousDelay);
    emit StrictModeSet(noteId, strictMode);
    for (uint256 i = 0; i < flaggers.length; i++) {
      address flagger = flaggers[i];
      if (flagger == address(0) || flagger == delegateTo || isSpendFlagger[noteId][flagger]) continue;
      isSpendFlagger[noteId][flagger] = true;
      spendFlaggerList[noteId].push(flagger);
      emit SpendFlaggerSet(noteId, flagger, true);
    }
  }

  function _includeFineIds(uint256 noteId, bytes32[] memory ids) private {
    for (uint256 i = 0; i < ids.length; i++) {
      bytes32 id = ids[i];
      if (id == bytes32(0) || fineListed[noteId][id]) continue;
      fineListed[noteId][id] = true;
      fineListIds[noteId].push(id);
      emit FineListSet(noteId, id, true);
    }
  }

  function _copySpendPolicy(uint256 fromNoteId, uint256 toNoteId, address newDelegate) private {
    SpendPolicy memory policy = spendPolicies[fromNoteId];
    _writePolicy(toNoteId, policy.delay, policy.unsuspiciousDelay, policy.strictMode,
      spendFlaggerList[fromNoteId], newDelegate);
    _includeFineIds(toNoteId, fineListIds[fromNoteId]);
  }

  /// @dev A delegate can never also be a flagger on their own note.
  function _removeFlagger(uint256 noteId, address account) private {
    if (!isSpendFlagger[noteId][account]) return;
    isSpendFlagger[noteId][account] = false;
    _removeAddress(spendFlaggerList[noteId], account);
    emit SpendFlaggerSet(noteId, account, false);
  }

  function _deleteNote(uint256 noteId) private {
    delete notes[noteId];
    delete reimbursementClaims[noteId];
    delete spendPolicies[noteId];
    bytes32[] storage ids = fineListIds[noteId];
    for (uint256 i = 0; i < ids.length; i++) delete fineListed[noteId][ids[i]];
    delete fineListIds[noteId];
    address[] storage list = spendFlaggerList[noteId];
    for (uint256 i = 0; i < list.length; i++) delete isSpendFlagger[noteId][list[i]];
    delete spendFlaggerList[noteId];
  }

  function _removeBytes32(bytes32[] storage list, bytes32 value) private {
    for (uint256 i = 0; i < list.length; i++) {
      if (list[i] == value) { list[i] = list[list.length - 1]; list.pop(); return; }
    }
  }

  function _removeAddress(address[] storage list, address value) private {
    for (uint256 i = 0; i < list.length; i++) {
      if (list[i] == value) { list[i] = list[list.length - 1]; list.pop(); return; }
    }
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

    IERC20(paymentToken).forceApprove(primaryMarket, cost);
    IFundingMarket(primaryMarket).buyERC1155(address(this), erc1155Contract, tokenIds, counts, "");
    IERC20(paymentToken).forceApprove(primaryMarket, 0);

    emit ERC1155Purchased(_msgSender(), erc1155Contract, tokenIds, counts, cost, inputNoteIds, outputNoteIds);
  }

  /// @dev Checks one paying note and returns its exact share of the cost.
  function _spendFromNote(
    uint256 noteId,
    uint256 shares,
    uint256 cost,
    uint256 count,
    address paymentToken,
    address primaryMarket
  ) private returns (uint256 spent) {
    // slither-disable-next-line incorrect-equality
    if (shares == 0) revert InvalidPurchaseShares();
    Note storage note = _existing(noteId);
    if (pendingSpends[noteId].exists) revert SpendAlreadyScheduled();
    if (!scheduledExecution) {
      if (_msgSender() != (note.delegate == address(0) ? note.donor : note.delegate)) revert NotController();
      if (note.delegate != address(0)) {
        (uint256 effectiveDelay, uint8 class) = _classification(noteId, primaryMarket);
        if (effectiveDelay != 0) revert SpendMustBeScheduled();
        emit SpendClassResolved(noteId, class, _routeBeneficiaryId(primaryMarket));
      }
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

    (address paymentToken, uint256 refundValue) = abi.decode(
      Address.functionDelegateCall(address(marketCalls),
      abi.encodeCall(ReceiptMarketCalls.refundReceipt,
        (primaryMarket, receipt.token, receipt.tokenId, receipt.amount))),
      (address, uint256));

    refundNoteId = _cashFromReceipt(noteId, refundValue, paymentToken);
    _consume(noteId, receipt.amount);
    emit RefundedIntoNote(_msgSender(), primaryMarket, receipt.token, receipt.tokenId, refundValue,
      paymentToken, noteId, refundNoteId);
  }

  /// @notice Reimbursement this receipt has earned and not yet collected.
  function claimableReimbursement(uint256 receiptNoteId) public view returns (uint256) {
    ReimbursementClaim storage claim = reimbursementClaims[receiptNoteId];
    if (claim.primaryMarket == address(0)) return 0;
    return IReimbursementMarket(claim.primaryMarket).reimbursementEarnedBy(claim.contribution) - claim.withdrawn;
  }

  /**
   * @notice Collect this receipt's earned reimbursement as a new cash note with the receipt's
   *         donor, delegate, and spending rules. The receipt stays, for later reimbursements.
   */
  function claimReimbursementIntoNote(uint256 receiptNoteId, address primaryMarket)
    external nonReentrant returns (uint256 reimbursementNoteId)
  {
    _requireReceiptController(receiptNoteId, primaryMarket);
    uint256 amount = claimableReimbursement(receiptNoteId);
    if (amount == 0) revert NoReimbursementAvailable();
    reimbursementClaims[receiptNoteId].withdrawn += amount;

    (address paymentToken, uint256 received) = abi.decode(Address.functionDelegateCall(address(marketCalls),
      abi.encodeCall(ReceiptMarketCalls.withdrawReimbursement, (primaryMarket, amount))), (address, uint256));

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

    (address paymentToken, uint256 received) = abi.decode(Address.functionDelegateCall(address(marketCalls),
      abi.encodeCall(ReceiptMarketCalls.redeemPrincipal, (primaryMarket, contribution))), (address, uint256));
    if (earned != 0) {
      (, uint256 reimbursed) = abi.decode(Address.functionDelegateCall(address(marketCalls),
        abi.encodeCall(ReceiptMarketCalls.withdrawReimbursement, (primaryMarket, earned))), (address, uint256));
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
}
