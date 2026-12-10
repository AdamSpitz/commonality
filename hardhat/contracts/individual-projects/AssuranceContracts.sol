//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import {ContractMetadata} from "../utils/ContractMetadata.sol";
import {IAssuranceCondition, ISuccessLockable} from "./IAssuranceCondition.sol";

error ArrayLengthMismatch();
error PriceAlreadySet();
error PriceNotSet();
error UnsupportedERC1155();
error InvalidERC1155Address();
error NoReimbursementAvailable();
error ForgoAmountExceedsAllowed();
error ReimbursementAlreadyStarted();
error PoolClosed();
error PaymentLimitExceeded();
error InsufficientRedemptionPot(uint256 available, uint256 required);
error ClaimWindowStillOpen(uint256 opensAt);
error PaymentsAlreadyRecorded();
error OnlyRecipientCanWithdraw();
error ConditionNotMet();
error ConditionNotFailed();
error ConditionHasFailed();
error ConditionAlreadySet();
error ConditionNotSet();
error InvalidPaymentTokenAddress();
error InvalidConditionAddress();
error ZeroAddress();
error InvalidQuantities();

/// @notice Recognition receipts plus fixed-share reimbursement of early contributors ("scouts").
/// @dev Shares are frozen once the first reimbursement lands: no new scout purchases after
///      success, and forgo is refused once totalReimbursed > 0. So every scout's entitlement is
///          earned(h)    = floor(shares(h) * totalReimbursed / totalScoutShares)
///          remaining(h) = floor(shares(h) * (totalScoutShares - totalReimbursed) / totalScoutShares)
///      Both round down, so the sums can never exceed the cash that backs them
///      (totalReimbursed and the pot respectively). Unallocatable dust stays in the contract.
///      This ratio is intentional. Crediting each scout inside reimburse would be O(n) in the
///      number of scouts, and the contract has no scout list to walk. Do not "simplify" it into
///      a loop. See specs/tech/subsystems/lazyGiving/reimbursement-pools.md.
///
///      Pot allocation at release, before payouts, subject to rounding down:
///          Σ unreimbursedValue(scoutShares[h] - redeemedScoutShares[h])
///        + Σ reimburserBalance[h]
///        + Σ donatedBalance[h]
///        <= pot
///      Reimbursement cash covers earned-but-unwithdrawn the same way:
///          Σ (earnedReimbursement(h) - reimbursementsWithdrawn[h])
///        <= totalReimbursed - Σ reimbursementsWithdrawn[h]
///      Token balance must cover pot + (totalReimbursed - withdrawn), plus dust already left
///      behind. Reimbursement deposits are not part of pot; they are the second obligation.
///      Do not require equality. paymentToken is a standard ERC-20: no fees, rebasing, or callbacks.
///
///      Lifecycle is one stored Stage. effectiveStage() may report live success before it is
///      stored; storing happens on actions, not on that view, and calls lockSuccess. Stored
///      success is permanent even if a cancellable condition later lapses. A reverted action
///      (a scout buy after live success) does not keep the record, so it does not start the clock.
// solhint-disable-next-line max-states-count
contract MultiERC1155AssuranceContract is Ownable, ContractMetadata, ReentrancyGuard, ERC1155Holder {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_TOTAL = 2 ** 96;

    enum Stage { Funding, Succeeded, Claimed, Released, Failed }

    address public immutable erc1155Addr;
    address internal immutable _recipient;
    address public immutable paymentToken;

    mapping(uint256 => uint256) private _prices;
    mapping(uint256 => bool) private _priceSet;
    /// @notice Funding progress. Redemptions do not decrease it; do not recompute it from balances.
    uint256 private _totalReceivedValue;

    /// @notice Stored lifecycle only. Never written from a view.
    Stage public stage;
    /// @notice Set when the recipient refuses after success. The pot is released to
    ///         contributors, but the work was not taken, so the registry may free it.
    ///         An expired claim window does not set this: that funding still counts.
    bool public proceedsRefused;
    /// @notice Scout and donation money held for the recipient (or, after release, for its payers).
    uint256 public pot;
    uint256 public totalPaid;
    uint256 public succeededAt;

    uint256 public totalScoutShares;
    uint256 public totalReimbursed;
    uint256 public donatedSupply;
    mapping(address => uint256) public scoutShares;
    mapping(address => uint256) public redeemedScoutShares;
    mapping(address => uint256) public reimbursementsWithdrawn;
    mapping(address => uint256) public reimburserBalance;
    mapping(address => uint256) public donatedBalance;

    IAssuranceCondition internal _condition;
    bool private _conditionSet;
    /// @dev Set when success is stored. After that, success is final even if the live answer changes.
    bool private _successLocked;
    /// @dev Whether the condition implements ISuccessLockable (probed once in _setCondition).
    bool private _conditionLockable;

    event AssuranceContractInitialized(address indexed recipient, address indexed condition);
    /// @dev Direct claim emits PoolClaimed. Kept so indexers that still register this name resolve it.
    event AssuranceContractWithdrawal(address indexed recipient, uint256 value);
    event ERC1155Offered(address indexed erc1155Addr, uint256 id, uint256 price);
    event ERC1155Bought(
        address indexed participant, address indexed erc1155Addr, uint256 totalCost, uint256[] ids, uint256[] counts
    );
    event ERC1155Sold(
        address indexed participant, address indexed erc1155Addr, uint256 totalCost, uint256[] ids, uint256[] counts
    );
    event SuccessNoted(uint256 succeededAt);
    event PoolScoutPurchased(address indexed holder, uint256 amount, uint256 shares);
    event PoolNormalDonation(address indexed holder, uint256 amount);
    event PoolPurchased(address indexed buyer, uint256 amount, uint256 totalReimbursed);
    event PoolForgone(address indexed holder, uint256 amount, uint256 shares);
    event PoolWithdrawal(address indexed holder, address to, uint256 amount);
    event PoolClaimed(address indexed to, uint256 amount);
    event PoolReleased();
    event PoolFailureRecorded();
    event PoolReceiptRefund(address indexed holder, uint256 scout, uint256 donated);
    // kind: 0 scout, 1 reimburser, 2 donated. shares is the scout shares redeemed (kind 0) or the amount.
    event PoolRedeemed(address indexed holder, uint256 indexed kind, uint256 shares, uint256 amount);

    constructor(address owner, address recipient, address token, address receipts, string memory metadata)
        Ownable(owner)
    {
        if (token == address(0)) revert InvalidPaymentTokenAddress();
        if (receipts == address(0)) revert InvalidERC1155Address();
        _recipient = recipient;
        paymentToken = token;
        erc1155Addr = receipts;
        emit ContractMetadataUpdated(metadata);
    }

    // ---- Lifecycle views (no writes, no lockSuccess) ----------------------------------------

    /// @notice Stored stage, plus live success/failure and an elapsed claim window.
    ///         Succeeded/Claimed/Released/Failed stay put if a cancellable condition later lapses.
    function effectiveStage() public view returns (Stage) {
        if (stage == Stage.Failed || stage == Stage.Claimed || stage == Stage.Released) return stage;
        if (stage == Stage.Succeeded) {
            if (block.timestamp >= succeededAt + unclaimedProceedsWindow()) return Stage.Released;
            return Stage.Succeeded;
        }
        if (_liveSucceeded()) return Stage.Succeeded;
        if (_liveFailed()) return Stage.Failed;
        return Stage.Funding;
    }

    function hasSucceeded() external view returns (bool) {
        Stage current = effectiveStage();
        return current == Stage.Succeeded || current == Stage.Claimed || current == Stage.Released;
    }

    function hasFailed() public view returns (bool) {
        return effectiveStage() == Stage.Failed;
    }

    function unclaimedProceedsWindow() public view virtual returns (uint256) { return 365 days; }

    function getAssuranceContractProgress() public view returns (uint256) { return _totalReceivedValue; }

    function erc1155TotalCost(address token, uint256[] calldata ids, uint256[] calldata counts)
        public view returns (uint256)
    {
        uint256 total = 0;
        for (uint256 i = 0; i < ids.length; i++) {
            total += erc1155Price(token, ids[i]) * counts[i];
        }
        return total;
    }

    // ---- Admin (does not observe success) ---------------------------------------------------

    function setCondition(IAssuranceCondition condition) external onlyOwner {
        if (totalPaid != 0) revert PaymentsAlreadyRecorded();
        _setCondition(condition);
    }

    function setPricesERC1155(uint256[] memory ids, uint256[] memory prices) external onlyOwner {
        if (ids.length != prices.length) revert ArrayLengthMismatch();
        for (uint256 i; i < ids.length; ++i) {
            if (_priceSet[ids[i]]) revert PriceAlreadySet();
            _priceSet[ids[i]] = true;
            _prices[ids[i]] = prices[i];
            emit ERC1155Offered(erc1155Addr, ids[i], prices[i]);
        }
    }

    // ---- Money in ---------------------------------------------------------------------------

    function buyERC1155(
        address buyer, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata data
    ) external nonReentrant {
        _buyERC1155(buyer, token, ids, counts, data, true);
    }

    function donateNormallyERC1155(
        address buyer, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata data
    ) external nonReentrant {
        if (_buyERC1155(buyer, token, ids, counts, data, false) == 0) revert ForgoAmountExceedsAllowed();
    }

    /// @notice Pay back early contributors. Splits pro rata over the frozen scout shares.
    function reimburse(address buyer, uint256 maximum, bool requirePotOpen)
        external nonReentrant returns (uint256 allocated)
    {
        if (buyer == address(0)) revert ZeroAddress();
        _recordLiveSuccess();
        _revertUnlessStoredSuccess();
        if (effectiveStage() == Stage.Released) revert PoolClosed();
        // requirePotOpen protects a payer who submitted before claim. ADR 0028.
        if (requirePotOpen && stage != Stage.Succeeded) revert PoolClosed();
        uint256 remaining = totalScoutShares - totalReimbursed;
        if (maximum == 0 || remaining == 0) revert NoReimbursementAvailable();
        allocated = Math.min(maximum, remaining);
        _receive(allocated);
        totalReimbursed += allocated;
        reimburserBalance[buyer] += allocated;
        emit PoolPurchased(buyer, allocated, totalReimbursed);
        IERC20(paymentToken).safeTransferFrom(msg.sender, address(this), allocated);
    }

    // ---- Failure refunds --------------------------------------------------------------------

    function refundERC1155(
        address holder, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata data
    ) external nonReentrant {
        if (stage != Stage.Failed) requireAssuranceContractHasFailed();
        if (ids.length != counts.length) revert InvalidQuantities();
        if (holder == address(0)) revert ZeroAddress();
        uint256 refundValue = erc1155TotalCost(token, ids, counts);
        _totalReceivedValue -= refundValue;
        _recordPrimaryRefund(holder, refundValue);
        IERC1155(token).safeBatchTransferFrom(holder, address(this), ids, counts, data);
        IERC20(paymentToken).safeTransfer(holder, refundValue);
        emit ERC1155Sold(holder, token, refundValue, ids, counts);
    }

    function noteFailure() external nonReentrant {
        if (stage == Stage.Failed) return;
        requireAssuranceContractHasFailed();
        _recordFailure();
    }

    function noteSuccess() public nonReentrant {
        _recordLiveSuccess();
        _revertUnlessStoredSuccess();
    }

    // ---- Scout entitlement ------------------------------------------------------------------

    /// @notice Total reimbursement this holder has earned so far (withdrawn or not).
    function earnedReimbursement(address holder) public view returns (uint256) {
        return reimbursementEarnedBy(scoutShares[holder]);
    }

    /// @notice What `shares` scout shares have earned so far. Lets a holder (such as
    ///         DelegatableNotes) divide its own shares among sub-accounts without
    ///         over-promising: floor(a) + floor(b) <= floor(a + b).
    function reimbursementEarnedBy(uint256 shares) public view returns (uint256) {
        return totalScoutShares == 0 ? 0 : Math.mulDiv(shares, totalReimbursed, totalScoutShares);
    }

    function withdrawableReimbursements(address holder) public view returns (uint256) {
        return earnedReimbursement(holder) - reimbursementsWithdrawn[holder];
    }

    /// @notice The not-yet-reimbursed part of these scout shares: what they could still earn,
    ///         or what they redeem from the pot if it is released.
    function unreimbursedValue(uint256 shares) public view returns (uint256) {
        return totalScoutShares == 0 ? 0 : Math.mulDiv(shares, totalScoutShares - totalReimbursed, totalScoutShares);
    }

    function futureReimbursementClaims(address holder) external view returns (uint256) {
        Stage current = effectiveStage();
        return current == Stage.Released || current == Stage.Failed ? 0 : unreimbursedValue(scoutShares[holder]);
    }

    function outstandingReimbursementTotal() external view returns (uint256) {
        Stage current = effectiveStage();
        if (current == Stage.Failed || current == Stage.Released) return 0;
        return totalScoutShares - totalReimbursed;
    }

    /// @notice Turn some of your scout claim into a plain donation. Only before the first
    ///         reimbursement, and not after the claim.
    function forgoReimbursement(uint256 amount) external nonReentrant { _forgo(msg.sender, amount); }

    function forgoAllReimbursement() external nonReentrant { _forgo(msg.sender, scoutShares[msg.sender]); }

    function withdrawReimbursement() external nonReentrant {
        _withdrawReimbursement(msg.sender, msg.sender, withdrawableReimbursements(msg.sender));
    }

    function withdrawReimbursementTo(address to, uint256 amount) external nonReentrant {
        _withdrawReimbursement(msg.sender, to, amount);
    }

    // ---- Recipient --------------------------------------------------------------------------

    function claim() external virtual nonReentrant { _authorizeDirect(); _claim(_recipient); }

    /// @dev Direct-recipient claim. Identity-held variants override this with UseClaim.
    function withdraw() external virtual nonReentrant { _authorizeDirect(); _claim(_recipient); }

    function refuse() external virtual nonReentrant { _authorizeDirect(); _refuse(); }

    function releaseExpired() public nonReentrant { _releaseExpired(); }

    // ---- Released pot: everyone gets back what the recipient did not take ------------------
    // Scouts get the unreimbursed part of their shares (their reimbursed part is already
    // withdrawable), reimbursers get back what they paid, donors get back their donation.

    function reclaimUnclaimedShare() external nonReentrant { _redeemAll(msg.sender); }

    /// @notice Redeem part of your scout shares from a released pot. Earned reimbursement stays withdrawable.
    function redeemPoolSharesTo(address to, uint256 shares) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        _releaseExpired();
        amount = _redeemScout(msg.sender, shares);
        _payRedemption(to, amount);
    }

    // ---- Internal: purchases and refunds ---------------------------------------------------

    // Public buyers are nonReentrant. The token callback cannot re-enter a purchase.
    // slither-disable-next-line reentrancy-no-eth
    function _buyERC1155(
        address buyer,
        address token,
        uint256[] calldata ids,
        uint256[] calldata counts,
        bytes calldata data,
        bool recordContributionBasis
    ) internal returns (uint256 requiredValue) {
        _recordLiveSuccess();
        if (recordContributionBasis) _requireScoutBuyingAllowed();
        else _requireNormalBuyingAllowed();
        if (ids.length != counts.length) revert InvalidQuantities();
        requiredValue = erc1155TotalCost(token, ids, counts);
        IERC20(paymentToken).safeTransferFrom(msg.sender, address(this), requiredValue);
        _totalReceivedValue += requiredValue;
        if (recordContributionBasis) _recordPrimaryPurchase(buyer, requiredValue);
        else _recordNormalPurchase(buyer, requiredValue);
        // This purchase may have satisfied a condition that reads funding progress.
        _recordLiveSuccess();
        IERC1155(token).safeBatchTransferFrom(address(this), buyer, ids, counts, data);
        emit ERC1155Bought(buyer, token, requiredValue, ids, counts);
    }

    function _recordPrimaryPurchase(address buyer, uint256 value) internal {
        // Scout purchases are refused after success, so no reimbursement has happened yet.
        _receive(value);
        scoutShares[buyer] += value;
        totalScoutShares += value;
        pot += value;
        emit PoolScoutPurchased(buyer, value, scoutShares[buyer]);
    }

    function _recordNormalPurchase(address buyer, uint256 value) internal {
        _receive(value);
        donatedBalance[buyer] += value;
        donatedSupply += value;
        pot += value;
        emit PoolNormalDonation(buyer, value);
    }

    function _recordPrimaryRefund(address holder, uint256 value) internal {
        // Failure and success are exclusive, so totalReimbursed is zero here.
        _recordFailure();
        uint256 scout = Math.min(value, scoutShares[holder]);
        scoutShares[holder] -= scout;
        totalScoutShares -= scout;
        uint256 donated = value - scout;
        donatedBalance[holder] -= donated;
        donatedSupply -= donated;
        pot -= value;
        emit PoolReceiptRefund(holder, scout, donated);
    }

    function erc1155Price(address token, uint256 id) internal view returns (uint256) {
        if (token != erc1155Addr) revert UnsupportedERC1155();
        if (!_priceSet[id]) revert PriceNotSet();
        return _prices[id];
    }

    function _receive(uint256 amount) internal {
        if (amount > MAX_TOTAL - totalPaid) revert PaymentLimitExceeded();
        totalPaid += amount;
    }

    // ---- Internal: lifecycle ----------------------------------------------------------------

    /// @dev If funding is still open and the condition reports success, lock it and start the
    ///      claim window. A later revert in this transaction undoes the record.
    function _recordLiveSuccess() internal {
        if (stage != Stage.Funding || !_liveSucceeded()) return;
        // Owner-set condition. Public entry points that reach this are nonReentrant.
        // slither-disable-next-line reentrancy-no-eth
        requireAssuranceContractHasSucceeded();
        succeededAt = block.timestamp;
        stage = Stage.Succeeded;
        emit SuccessNoted(succeededAt);
    }

    /// @dev Call only after _recordLiveSuccess. Live failure is ConditionHasFailed; recorded failure is PoolClosed.
    function _revertUnlessStoredSuccess() internal view {
        if (stage == Stage.Succeeded || stage == Stage.Claimed || stage == Stage.Released) return;
        if (stage == Stage.Failed) revert PoolClosed();
        requireAssuranceContractHasNotFailed();
        revert ConditionNotMet();
    }

    function _requireScoutBuyingAllowed() internal view {
        if (stage != Stage.Funding) revert PoolClosed();
        requireAssuranceContractHasNotFailed();
    }

    function _requireNormalBuyingAllowed() internal view {
        if (stage == Stage.Failed || stage == Stage.Claimed || stage == Stage.Released) revert PoolClosed();
        if (_claimWindowElapsed()) revert PoolClosed();
        if (stage == Stage.Funding) requireAssuranceContractHasNotFailed();
    }

    function _forgo(address holder, uint256 amount) internal {
        _recordLiveSuccess();
        if (stage > Stage.Succeeded || _claimWindowElapsed()) revert PoolClosed();
        if (stage == Stage.Funding) requireAssuranceContractHasNotFailed();
        if (totalReimbursed != 0) revert ReimbursementAlreadyStarted();
        if (amount == 0 || amount > scoutShares[holder]) revert ForgoAmountExceedsAllowed();
        scoutShares[holder] -= amount;
        totalScoutShares -= amount;
        donatedBalance[holder] += amount;
        donatedSupply += amount;
        emit PoolForgone(holder, amount, scoutShares[holder]);
    }

    function _withdrawReimbursement(address holder, address to, uint256 amount) internal {
        if (to == address(0) || amount == 0 || amount > withdrawableReimbursements(holder)) {
            revert NoReimbursementAvailable();
        }
        reimbursementsWithdrawn[holder] += amount;
        emit PoolWithdrawal(holder, to, amount);
        IERC20(paymentToken).safeTransfer(to, amount);
    }

    function _authorizeDirect() internal view {
        if (msg.sender != _recipient) revert OnlyRecipientCanWithdraw();
    }

    // claim and withdraw are nonReentrant. pot is zeroed before the token moves.
    // slither-disable-next-line reentrancy-no-eth
    function _claim(address to) internal {
        _recordLiveSuccess();
        _revertUnlessStoredSuccess();
        if (effectiveStage() != Stage.Succeeded) revert PoolClosed();
        stage = Stage.Claimed;
        uint256 amount = pot;
        pot = 0;
        emit PoolClaimed(to, amount);
        IERC20(paymentToken).safeTransfer(to, amount);
    }

    function _refuse() internal {
        if (stage == Stage.Claimed || stage == Stage.Released || stage == Stage.Failed) revert PoolClosed();
        // slither-disable-next-line reentrancy-no-eth
        _recordLiveSuccess();
        // Refuse after success releases immediately, including an elapsed-but-unrecorded window.
        // Refuse without success records failure even if the condition has not failed yet.
        if (stage == Stage.Succeeded) {
            proceedsRefused = true;
            _release();
        } else _recordFailure();
    }

    function _releaseExpired() internal {
        if (stage == Stage.Released) return;
        if (effectiveStage() != Stage.Released) {
            revert ClaimWindowStillOpen(succeededAt + unclaimedProceedsWindow());
        }
        _release();
    }

    function _release() internal {
        stage = Stage.Released;
        emit PoolReleased();
    }

    /// @dev Failure is an explicit transition from Funding, not a side effect of every action.
    function _recordFailure() internal {
        if (stage == Stage.Failed) return;
        if (stage != Stage.Funding) revert PoolClosed();
        stage = Stage.Failed;
        emit PoolFailureRecorded();
    }

    function _claimWindowElapsed() internal view returns (bool) {
        return stage == Stage.Succeeded && block.timestamp >= succeededAt + unclaimedProceedsWindow();
    }

    function _redeemAll(address holder) internal {
        _releaseExpired();
        uint256 amount = _redeemScout(holder, scoutShares[holder] - redeemedScoutShares[holder]);
        uint256 reimburser = reimburserBalance[holder];
        uint256 donated = donatedBalance[holder];
        reimburserBalance[holder] = 0;
        donatedBalance[holder] = 0;
        donatedSupply -= donated;
        emit PoolRedeemed(holder, 1, reimburser, reimburser);
        emit PoolRedeemed(holder, 2, donated, donated);
        _payRedemption(holder, amount + reimburser + donated);
    }

    function _redeemScout(address holder, uint256 shares) internal returns (uint256 amount) {
        // Shares are marked redeemed, never burned: burning would change
        // totalScoutShares and with it everyone's earnedReimbursement.
        if (shares > scoutShares[holder] - redeemedScoutShares[holder]) revert NoReimbursementAvailable();
        redeemedScoutShares[holder] += shares;
        amount = unreimbursedValue(shares);
        emit PoolRedeemed(holder, 0, shares, amount);
    }

    function _payRedemption(address to, uint256 amount) internal {
        if (amount > pot) revert InsufficientRedemptionPot(pot, amount);
        pot -= amount;
        IERC20(paymentToken).safeTransfer(to, amount);
    }

    // ---- Internal: condition ----------------------------------------------------------------

    function _setCondition(IAssuranceCondition condition) internal {
        if (_conditionSet) revert ConditionAlreadySet();
        if (address(condition) == address(0)) revert InvalidConditionAddress();
        _condition = condition;
        _conditionSet = true;
        (bool ok, bytes memory ret) = address(condition).staticcall(
            abi.encodeCall(ISuccessLockable.successLocked, ())
        );
        _conditionLockable = ok && ret.length == 32;
        emit AssuranceContractInitialized(_recipient, address(condition));
    }

    function _liveSucceeded() internal view returns (bool) {
        return _successLocked || (_conditionSet && _condition.hasSucceeded());
    }

    function _liveFailed() internal view returns (bool) {
        return _conditionSet && !_successLocked && _condition.hasFailed();
    }

    function requireAssuranceContractHasSucceeded() internal {
        if (_successLocked) return;
        if (!_conditionSet) revert ConditionNotSet();
        if (!_condition.hasSucceeded()) revert ConditionNotMet();
        _successLocked = true;
        // Conditions whose success could be undone (e.g. CancellableCondition) are locked too,
        // so every other reader of the condition sees the same final answer.
        if (_conditionLockable) ISuccessLockable(address(_condition)).lockSuccess();
    }

    function requireAssuranceContractHasFailed() internal view {
        if (!_conditionSet) revert ConditionNotSet();
        if (_successLocked) revert ConditionNotFailed();
        if (!_condition.hasFailed()) revert ConditionNotFailed();
    }

    function requireAssuranceContractHasNotFailed() internal view {
        if (!_conditionSet) revert ConditionNotSet();
        if (_successLocked) return;
        if (_condition.hasFailed()) revert ConditionHasFailed();
    }
}
