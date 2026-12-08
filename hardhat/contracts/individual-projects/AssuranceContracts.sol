//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ContractMetadata} from "../utils/ContractMetadata.sol";
import {ERC1155PrimaryMarket} from "./ERC1155PrimaryMarket.sol";
import {AssuranceContract} from "./AssuranceContract.sol";
import {IAssuranceCondition} from "./IAssuranceCondition.sol";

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

/// @notice Recognition receipts plus fixed-share reimbursement of early contributors ("scouts").
/// @dev Shares are frozen once the first reimbursement lands: no new scout purchases after
///      success, and forgo is refused once totalReimbursed > 0. So every scout's entitlement is
///          earned(h)    = floor(shares(h) * totalReimbursed / totalScoutShares)
///          remaining(h) = floor(shares(h) * (totalScoutShares - totalReimbursed) / totalScoutShares)
///      Both round down, so the sums can never exceed the cash that backs them
///      (totalReimbursed and the pot respectively). Unallocatable dust stays in the contract.
///      See specs/tech/subsystems/lazyGiving/reimbursement-pools.md.
// solhint-disable-next-line max-states-count
contract MultiERC1155AssuranceContract is Ownable, ContractMetadata, AssuranceContract, ERC1155PrimaryMarket {
    using SafeERC20 for IERC20;
    uint256 public constant MAX_TOTAL = 2 ** 96;
    address public immutable erc1155Addr;
    mapping(uint256 => uint256) private _prices;
    mapping(uint256 => bool) private _priceSet;
    uint256 private _totalReceivedValue;

    enum PotState { Open, Claimed, Released }
    PotState public potState;
    /// @notice Scout and donation money held for the recipient (or, after release, for its payers).
    uint256 public pot;
    uint256 public totalPaid;
    uint256 public succeededAt;
    bool public failureRecorded;
    bool internal acceptanceClosed;

    uint256 public totalScoutShares;
    uint256 public totalReimbursed;
    uint256 public donatedSupply;
    mapping(address => uint256) public scoutShares;
    mapping(address => uint256) public redeemedScoutShares;
    mapping(address => uint256) public reimbursementsWithdrawn;
    mapping(address => uint256) public reimburserBalance;
    mapping(address => uint256) public donatedBalance;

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
        Ownable(owner) AssuranceContract(recipient, token)
    {
        if (receipts == address(0)) revert InvalidERC1155Address();
        erc1155Addr = receipts;
        emit ContractMetadataUpdated(metadata);
    }
    function hasSucceeded() external view returns (bool) { return !failureRecorded && _hasSucceeded(); }
    function hasFailed() public view returns (bool) {
        // succeededAt == 0 means success has not been noted. It is an unset
        // timestamp, not a balance that an attacker can overshoot.
        // slither-disable-next-line incorrect-equality
        return failureRecorded || (succeededAt == 0 && address(_condition) != address(0) && _condition.hasFailed());
    }
    function unclaimedProceedsWindow() public view virtual returns (uint256) { return 365 days; }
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
    function erc1155Price(address token, uint256 id) internal view override returns (uint256) {
        if (token != erc1155Addr) revert UnsupportedERC1155();
        if (!_priceSet[id]) revert PriceNotSet();
        return _prices[id];
    }
    function getAssuranceContractProgress() public view override returns (uint256) { return _totalReceivedValue; }
    function getTotalReceivedValue() internal view override returns (uint256) { return _totalReceivedValue; }
    function setTotalReceivedValue(uint256 value) internal override { _totalReceivedValue = value; }
    function settlementToken() internal view override returns (address) { return paymentToken; }
    function withdrawableRecipientBalance() internal view override returns (uint256) {
        return effectivePotState() == PotState.Open && !failureRecorded ? pot : 0;
    }
    function effectivePotState() public view returns (PotState) {
        if (potState == PotState.Open && succeededAt != 0
            && block.timestamp >= succeededAt + unclaimedProceedsWindow()) return PotState.Released;
        return potState;
    }
    function _requireNotFailed() internal view {
        if (failureRecorded) revert PoolClosed();
        requireAssuranceContractHasNotFailed();
    }
    function _requireUnreleased() internal view {
        if (effectivePotState() == PotState.Released) revert PoolClosed();
        _requireNotFailed();
    }
    function requireBuyingAllowed() internal view virtual override {
        _requireUnreleased();
        if (potState != PotState.Open || acceptanceClosed || _hasSucceeded()) revert PoolClosed();
    }
    function requireNormalBuyingAllowed() internal view override {
        _requireUnreleased();
        if (potState != PotState.Open || acceptanceClosed) revert PoolClosed();
    }
    function requireRefundsAllowed() internal view override {
        if (!failureRecorded) requireAssuranceContractHasFailed();
    }
    function _receive(uint256 amount) internal {
        if (amount > MAX_TOTAL - totalPaid) revert PaymentLimitExceeded();
        totalPaid += amount;
    }

    // ---- Money in -------------------------------------------------------------------------

    function recordPrimaryPurchase(address buyer, uint256 value) internal override {
        // requireBuyingAllowed() refuses scout purchases after success, so no
        // reimbursement has happened yet and shares are still free to change.
        _receive(value);
        scoutShares[buyer] += value;
        totalScoutShares += value;
        pot += value;
        emit PoolScoutPurchased(buyer, value, scoutShares[buyer]);
    }
    function recordNormalPurchase(address buyer, uint256 value) internal override {
        _receive(value);
        donatedBalance[buyer] += value;
        donatedSupply += value;
        pot += value;
        emit PoolNormalDonation(buyer, value);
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
        _noteSuccess(); _requireUnreleased();
        if (requirePotOpen && potState != PotState.Open) revert PoolClosed();
        uint256 remaining = totalScoutShares - totalReimbursed;
        if (maximum == 0 || remaining == 0) revert NoReimbursementAvailable();
        allocated = Math.min(maximum, remaining);
        _receive(allocated);
        totalReimbursed += allocated;
        reimburserBalance[buyer] += allocated;
        emit PoolPurchased(buyer, allocated, totalReimbursed);
        IERC20(paymentToken).safeTransferFrom(msg.sender, address(this), allocated);
    }

    // ---- Failure refunds -------------------------------------------------------------------

    function recordPrimaryRefund(address holder, uint256 value) internal override {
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
    function noteFailure() external nonReentrant {
        if (!failureRecorded) requireAssuranceContractHasFailed();
        _recordFailure();
    }
    function _recordFailure() internal {
        if (succeededAt != 0) revert PoolClosed();
        if (!failureRecorded) { failureRecorded = true; acceptanceClosed = true; emit PoolFailureRecorded(); }
    }
    function noteSuccess() public nonReentrant { _noteSuccess(); }
    function _noteSuccess() internal {
        _requireNotFailed();
        if (succeededAt == 0) {
            // Owner-set condition. Public entry points that reach this are nonReentrant.
            // slither-disable-next-line reentrancy-no-eth
            requireAssuranceContractHasSucceeded();
            succeededAt = block.timestamp;
            emit SuccessNoted(succeededAt);
        }
    }

    // ---- Scout entitlement -----------------------------------------------------------------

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
    function reimbursableAmount(address holder) external view returns (uint256) {
        return withdrawableReimbursements(holder);
    }
    /// @notice The not-yet-reimbursed part of these scout shares: what they could still earn,
    ///         or what they redeem from the pot if it is released.
    function unreimbursedValue(uint256 shares) public view returns (uint256) {
        return totalScoutShares == 0 ? 0 : Math.mulDiv(shares, totalScoutShares - totalReimbursed, totalScoutShares);
    }
    function futureReimbursementClaims(address holder) external view returns (uint256) {
        return effectivePotState() == PotState.Released || hasFailed() ? 0 : unreimbursedValue(scoutShares[holder]);
    }
    function outstandingReimbursementTotal() external view returns (uint256) {
        if (hasFailed() || effectivePotState() == PotState.Released) return 0;
        return totalScoutShares - totalReimbursed;
    }
    /// @notice Turn some of your scout claim into a plain donation. Only before the first
    ///         reimbursement: after that, everyone's share is fixed.
    function forgoReimbursement(uint256 amount) external nonReentrant { _forgo(msg.sender, amount); }
    function forgoAllReimbursement() external nonReentrant { _forgo(msg.sender, scoutShares[msg.sender]); }
    function _forgo(address holder, uint256 amount) internal {
        _requireUnreleased();
        if (totalReimbursed != 0) revert ReimbursementAlreadyStarted();
        if (amount == 0 || amount > scoutShares[holder]) revert ForgoAmountExceedsAllowed();
        scoutShares[holder] -= amount; totalScoutShares -= amount;
        donatedBalance[holder] += amount; donatedSupply += amount;
        emit PoolForgone(holder, amount, scoutShares[holder]);
    }
    function withdrawReimbursement() external nonReentrant {
        _withdrawReimbursement(msg.sender, msg.sender, withdrawableReimbursements(msg.sender));
    }
    function withdrawReimbursementTo(address to, uint256 amount) external nonReentrant {
        _withdrawReimbursement(msg.sender, to, amount);
    }
    function _withdrawReimbursement(address holder, address to, uint256 amount) internal {
        if (to == address(0) || amount == 0 || amount > withdrawableReimbursements(holder)) {
            revert NoReimbursementAvailable();
        }
        reimbursementsWithdrawn[holder] += amount;
        emit PoolWithdrawal(holder, to, amount);
        IERC20(paymentToken).safeTransfer(to, amount);
    }

    // ---- Recipient -------------------------------------------------------------------------

    function claim() external virtual nonReentrant { _authorizeDirect(); _claim(_recipient); }
    function withdraw() external virtual override nonReentrant { _authorizeDirect(); _claim(_recipient); }
    function _authorizeDirect() internal view { if (msg.sender != _recipient) revert OnlyRecipientCanWithdraw(); }
    function _claim(address to) internal {
        _noteSuccess();
        if (effectivePotState() != PotState.Open) revert PoolClosed();
        potState = PotState.Claimed; acceptanceClosed = true;
        uint256 amount = pot; pot = 0;
        emit PoolClaimed(to, amount);
        IERC20(paymentToken).safeTransfer(to, amount);
    }
    function refuse() external virtual nonReentrant { _authorizeDirect(); _refuse(); }
    function _refuse() internal {
        if (potState != PotState.Open || failureRecorded) revert PoolClosed();
        acceptanceClosed = true;
        // slither-disable-next-line reentrancy-no-eth
        if (_hasSucceeded()) { _noteSuccess(); _release(); } else { _recordFailure(); }
    }
    function releaseExpired() public nonReentrant { _releaseExpired(); }
    function _releaseExpired() internal {
        if (potState == PotState.Released) return;
        // Recorded success is authoritative; do not consult a mutable condition
        // again or require recipient authorization to release an expired pot.
        if (effectivePotState() != PotState.Released) {
            revert ClaimWindowStillOpen(succeededAt + unclaimedProceedsWindow());
        }
        _release();
    }
    function _release() internal { potState = PotState.Released; acceptanceClosed = true; emit PoolReleased(); }

    // ---- Released pot: everyone gets back what the recipient did not take ------------------
    // Scouts get the unreimbursed part of their shares (their reimbursed part is already
    // withdrawable), reimbursers get back what they paid, donors get back their donation.

    function redeemPools() external nonReentrant { _redeemAll(msg.sender); }
    function reclaimUnclaimedShare() external nonReentrant { _redeemAll(msg.sender); }
    function _redeemAll(address holder) internal {
        _releaseExpired();
        uint256 amount = _redeemScout(holder, scoutShares[holder] - redeemedScoutShares[holder]);
        uint256 reimburser = reimburserBalance[holder]; uint256 donated = donatedBalance[holder];
        reimburserBalance[holder] = 0; donatedBalance[holder] = 0; donatedSupply -= donated;
        emit PoolRedeemed(holder, 1, reimburser, reimburser);
        emit PoolRedeemed(holder, 2, donated, donated);
        _payRedemption(holder, amount + reimburser + donated);
    }
    /// @notice Redeem part of your scout shares from a released pot. Earned reimbursement stays withdrawable.
    function redeemPoolSharesTo(address to, uint256 shares) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        _releaseExpired();
        amount = _redeemScout(msg.sender, shares); _payRedemption(to, amount);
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
}
