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
error PoolClosed();
error InvalidPool();
error PaymentLimitExceeded();
error InsufficientRedemptionPot(uint256 available, uint256 required);
error ClaimWindowStillOpen(uint256 opensAt);
error PaymentsAlreadyRecorded();

/// @notice Recognition receipts and internal, non-transferable face-value reimbursement pools.
/// @dev Purchases and settlement are O(1) in holder count. See reimbursement-pools.md.
contract MultiERC1155AssuranceContract is Ownable, ContractMetadata, AssuranceContract, ERC1155PrimaryMarket {
    using SafeERC20 for IERC20;
    uint256 public constant SCALE = 1e76;
    uint256 public constant MAX_TOTAL = 2 ** 96;
    uint256 public constant MAX_POOL_ID = 1;
    address public immutable erc1155Addr;
    mapping(uint256 => uint256) private _prices;
    mapping(uint256 => bool) private _priceSet;
    uint256 private _totalReceivedValue;

    enum PotState { Open, Claimed, Released }
    PotState public potState;
    uint256 public pot;
    uint256 public totalPaid;
    uint256 public succeededAt;
    bool public failureRecorded;
    bool internal acceptanceClosed;
    uint256[2] public unsoldSupply;
    uint256[2] public totalShares;
    uint256[2] public P = [SCALE, SCALE];
    uint256[2] public owed;
    uint256[2] public totalWithdrawable;
    uint256 public donatedSupply;
    struct Position { uint256 shares; uint256 checkpoint; uint256 remainder; uint256 credited; }
    mapping(address => Position) public positions;
    mapping(address => uint256) public pool1Balance;
    mapping(address => uint256) public donatedBalance;
    mapping(address => mapping(uint256 => uint256)) public withdrawable;
    mapping(address => uint256) public reimbursementsWithdrawn;

    event SuccessNoted(uint256 succeededAt);
    event PoolInitialized(uint256 version);
    event PoolScoutPurchased(address indexed holder, uint256 amount, uint256 shares);
    event PoolNormalDonation(address indexed holder, uint256 amount);
    event PoolPurchased(address indexed buyer, uint256 indexed soldPool, uint256 amount, uint256 product);
    event PoolForgone(address indexed holder, uint256 amount, uint256 sharesBurned, uint256 shares);
    event PoolSettled(address indexed holder, uint256 indexed poolId, uint256 credit, uint256 remainder);
    event PoolWithdrawal(address indexed holder, uint256 indexed poolId, address to, uint256 amount);
    event PoolClaimed(address indexed to, uint256 amount);
    event PoolReleased();
    event PoolFailureRecorded();
    event PoolReceiptRefund(address indexed holder, uint256 scout, uint256 donated);
    // kind: 0 scout, 1 reimburser, 2 donated.
    event PoolRedeemed(address indexed holder, uint256 indexed kind, uint256 sharesBurned, uint256 amount);

    constructor(address owner, address recipient, address token, address receipts, string memory metadata)
        Ownable(owner) AssuranceContract(recipient, token)
    {
        if (receipts == address(0)) revert InvalidERC1155Address();
        erc1155Addr = receipts;
        emit ContractMetadataUpdated(metadata);
        emit PoolInitialized(2);
    }
    function reimbursementAccountingVersion() external pure returns (uint256) { return 2; }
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
        if (potState == PotState.Open && succeededAt != 0 && block.timestamp >= succeededAt + unclaimedProceedsWindow()) return PotState.Released;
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
    function recordPrimaryPurchase(address buyer, uint256 value) internal override {
        _receive(value);
        _settle(buyer, 0);
        positions[buyer].shares += value;
        totalShares[0] += value;
        unsoldSupply[0] += value;
        pot += value;
        emit PoolScoutPurchased(buyer, value, positions[buyer].shares);
    }
    function recordNormalPurchase(address buyer, uint256 value) internal override {
        _receive(value);
        donatedBalance[buyer] += value;
        donatedSupply += value;
        pot += value;
        emit PoolNormalDonation(buyer, value);
    }
    function donateNormallyERC1155(address buyer, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata data) external nonReentrant {
        if (_buyERC1155(buyer, token, ids, counts, data, false) == 0) revert ForgoAmountExceedsAllowed();
    }
    function recordPrimaryRefund(address holder, uint256 value) internal override {
        _recordFailure();
        _settle(holder, 0);
        uint256 scout = Math.min(value, positions[holder].shares);
        positions[holder].shares -= scout;
        totalShares[0] -= scout;
        unsoldSupply[0] -= scout;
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
    function unsold(address holder, uint256 poolId) public view returns (uint256) {
        if (poolId > MAX_POOL_ID) revert InvalidPool();
        return poolId == 0 ? Math.mulDiv(positions[holder].shares, P[0], SCALE) : pool1Balance[holder];
    }
    function _pending(address holder) internal view returns (uint256 credit, uint256 remainder) {
        Position storage h = positions[holder];
        // Empty positions have no checkpoint yet. A settled full-buyout checkpoint
        // may legitimately be zero, so zero must never be treated as SCALE.
        if (h.shares == 0) return (0, h.remainder);
        uint256 delta = h.checkpoint - P[0];
        // mulDiv/mulmod keep the full product without a uint256 intermediate.
        // Both addends are below SCALE; their sum fits even at SCALE = 1e76.
        uint256 carry = h.remainder + mulmod(h.shares, delta, SCALE);
        credit = Math.mulDiv(h.shares, delta, SCALE) + carry / SCALE;
        remainder = carry % SCALE;
    }
    function withdrawableReimbursements(address holder) public view returns (uint256) {
        (uint256 pending,) = _pending(holder);
        return withdrawable[holder][0] + pending;
    }
    function reimbursableAmount(address holder) external view returns (uint256) { return withdrawableReimbursements(holder); }
    function futureReimbursementClaims(address holder) external view returns (uint256) {
        return effectivePotState() == PotState.Released || hasFailed() ? 0 : unsold(holder, 0);
    }
    /// @notice Available future reimbursement; unsoldSupply retains the raw audit budget.
    function outstandingReimbursementTotal() external view returns (uint256) {
        if (hasFailed() || effectivePotState() == PotState.Released || totalShares[0] == 0 || P[0] == 0) return 0;
        return unsoldSupply[0];
    }
    function _settle(address holder, uint256 poolId) internal {
        if (poolId > MAX_POOL_ID) revert InvalidPool();
        if (poolId != 0) return;
        (uint256 credit, uint256 remainder) = _pending(holder);
        Position storage h = positions[holder];
        h.checkpoint = P[0]; h.remainder = remainder; h.credited += credit;
        owed[0] -= credit; totalWithdrawable[0] += credit; withdrawable[holder][0] += credit;
        emit PoolSettled(holder, 0, credit, remainder);
    }
    function reimburse(address buyer, uint256 poolId, uint256 maximum, bool requirePotOpen) external nonReentrant returns (uint256 allocated) {
        if (buyer == address(0)) revert ZeroAddress();
        if (poolId == 0 || poolId > MAX_POOL_ID) revert InvalidPool();
        _noteSuccess(); _requireUnreleased();
        if (requirePotOpen && potState != PotState.Open) revert PoolClosed();
        uint256 soldPool = poolId - 1;
        uint256 supply = unsoldSupply[soldPool];
        if (maximum == 0 || supply == 0 || totalShares[soldPool] == 0 || P[soldPool] == 0) revert NoReimbursementAvailable();
        allocated = Math.min(maximum, supply);
        _receive(allocated);
        // Round remaining exposure up, delaying credit rather than promising
        // unfunded cash. Exact buyout must set the product to zero explicitly.
        P[soldPool] = allocated == supply ? 0 : Math.mulDiv(P[soldPool], supply - allocated, supply, Math.Rounding.Ceil);
        unsoldSupply[soldPool] -= allocated; owed[soldPool] += allocated; pool1Balance[buyer] += allocated;
        unsoldSupply[poolId] += allocated;
        emit PoolPurchased(buyer, soldPool, allocated, P[soldPool]);
        IERC20(paymentToken).safeTransferFrom(msg.sender, address(this), allocated);
    }
    function forgoReimbursement(uint256 amount) external nonReentrant { _forgo(msg.sender, amount, false); }
    function forgoAllReimbursement() external nonReentrant { _forgo(msg.sender, 0, true); }
    function _forgo(address holder, uint256 amount, bool all) internal {
        _requireUnreleased(); _settle(holder, 0);
        uint256 available = unsold(holder, 0);
        if (!all && (amount == 0 || amount > available)) revert ForgoAmountExceedsAllowed();
        if (all) amount = available;
        Position storage h = positions[holder];
        // Full forgo also burns sub-unit exposure, including when available is
        // zero. Already-earned fractional cash is deliberately left untouched.
        uint256 burned = all ? h.shares : Math.mulDiv(amount, SCALE, P[0], Math.Rounding.Ceil);
        h.shares -= burned; totalShares[0] -= burned; unsoldSupply[0] -= amount;
        donatedBalance[holder] += amount; donatedSupply += amount;
        emit PoolForgone(holder, amount, burned, h.shares);
    }
    function withdrawReimbursement() external nonReentrant {
        _settle(msg.sender, 0); _withdrawPool(msg.sender, 0, msg.sender, withdrawable[msg.sender][0]);
    }
    function withdrawReimbursementTo(address to, uint256 amount) external nonReentrant {
        _settle(msg.sender, 0); _withdrawPool(msg.sender, 0, to, amount);
    }
    function withdrawPool(uint256 poolId) external nonReentrant {
        _settle(msg.sender, poolId); _withdrawPool(msg.sender, poolId, msg.sender, withdrawable[msg.sender][poolId]);
    }
    function _withdrawPool(address holder, uint256 poolId, address to, uint256 amount) internal {
        if (to == address(0) || amount == 0 || amount > withdrawable[holder][poolId]) revert NoReimbursementAvailable();
        withdrawable[holder][poolId] -= amount; totalWithdrawable[poolId] -= amount; reimbursementsWithdrawn[holder] += amount;
        emit PoolWithdrawal(holder, poolId, to, amount);
        IERC20(paymentToken).safeTransfer(to, amount);
    }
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
        if (effectivePotState() != PotState.Released) revert ClaimWindowStillOpen(succeededAt + unclaimedProceedsWindow());
        _release();
    }
    function _release() internal { potState = PotState.Released; acceptanceClosed = true; emit PoolReleased(); }
    function redeemPools() external nonReentrant { _redeemAll(msg.sender); }
    function reclaimUnclaimedShare() external nonReentrant { _redeemAll(msg.sender); }
    function _redeemAll(address holder) internal {
        _releaseExpired(); _settle(holder, 0);
        uint256 amount = _burnScout(holder, positions[holder].shares);
        uint256 reimburser = pool1Balance[holder]; uint256 donated = donatedBalance[holder];
        pool1Balance[holder] = 0; donatedBalance[holder] = 0; donatedSupply -= donated;
        unsoldSupply[1] -= reimburser;
        emit PoolRedeemed(holder, 1, reimburser, reimburser);
        emit PoolRedeemed(holder, 2, donated, donated);
        _payRedemption(holder, amount + reimburser + donated);
    }
    /// @notice Custody exit for original-unit shares; earned cash remains withdrawable.
    function redeemPoolSharesTo(address to, uint256 shares) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        _releaseExpired(); _settle(msg.sender, 0);
        amount = _burnScout(msg.sender, shares); _payRedemption(to, amount);
    }
    function _burnScout(address holder, uint256 shares) internal returns (uint256 amount) {
        amount = Math.mulDiv(shares, P[0], SCALE);
        positions[holder].shares -= shares; totalShares[0] -= shares;
        // Release has stopped sales permanently; U remains an audit sale budget.
        emit PoolRedeemed(holder, 0, shares, amount);
    }
    function _payRedemption(address to, uint256 amount) internal {
        // A broken backing invariant must preserve the entire claim, including
        // shares burned and settlement performed earlier in this transaction.
        if (amount > pot) revert InsufficientRedemptionPot(pot, amount);
        pot -= amount;
        IERC20(paymentToken).safeTransfer(to, amount);
    }
}
