//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {MultiERC1155AssuranceContract} from "./AssuranceContracts.sol";

interface IProceedsBeneficiaryRegistry {
    function isVerified(bytes32 beneficiaryId) external view returns (bool);
    function payoutAddress(bytes32 beneficiaryId) external view returns (address);
    function claimWithdrawableAt(bytes32 beneficiaryId) external view returns (uint256);
}
error InvalidProceedsRegistry();
error UseClaim();
error NotPayoutAddress();
error AcceptanceClosed();
error NothingToClaim();
error ClaimWindowElapsed(uint256 closedAt);
error ClaimWaitingPeriodNotElapsed(uint256 withdrawableAt);
error NothingToReclaim();

/// @notice Identity resolution and authorization; all money/lifecycle rules live in the base.
abstract contract IdentityHeldProceeds is MultiERC1155AssuranceContract {
    address public immutable proceedsRegistry;
    bytes32 public immutable beneficiaryId;
    address internal immutable fixedPayout;
    uint256 private immutable _unclaimedWindow;
    event ProceedsClaimed(bytes32 indexed beneficiaryId, address indexed to, uint256 amount);
    event ProceedsRefused(bytes32 indexed beneficiaryId, address indexed payout);

    constructor(address owner, address token, address receipts, string memory metadata, address registry,
        bytes32 id, address payout, uint256 window, bool unboundPayout)
        // No fixed wallet: this contract holds the money until claim. `recipient()` then names
        // the locker, not the payee. Claim pays the registry's current payout address instead.
        MultiERC1155AssuranceContract(owner, payout == address(0) ? address(this) : payout, token, receipts, metadata)
    {
        if (window == 0 || (!unboundPayout && payout == address(0) && registry == address(0))) revert InvalidProceedsRegistry();
        proceedsRegistry = registry; beneficiaryId = id; fixedPayout = payout; _unclaimedWindow = window;
    }
    function unclaimedProceedsWindow() public view override returns (uint256) { return _unclaimedWindow; }
    function withdraw() external pure override { revert UseClaim(); }
    /// @dev The claim deadline is fixed when success is recorded. Proof must be
    ///      adopted early enough for the registry wait to end strictly before
    ///      that deadline. Late proof does not postpone contributor refunds.
    function claim() external override nonReentrant {
        address payout = _payout();
        _requireRegistryWaitElapsed();
        uint256 amount = pot;
        _claim(payout);
        emit ProceedsClaimed(beneficiaryId, payout, amount);
    }
    /// @dev Registry-resolved payouts cannot refuse during the claim wait. A rotation
    ///      must not turn an irreversible release into an immediate action.
    function refuse() external override nonReentrant {
        address payout = _payout();
        _requireRegistryWaitElapsed();
        _refuse();
        emit ProceedsRefused(beneficiaryId, payout);
    }
    function _requireRegistryWaitElapsed() internal view {
        if (fixedPayout == address(0) && proceedsRegistry != address(0)) {
            uint256 at = IProceedsBeneficiaryRegistry(proceedsRegistry).claimWithdrawableAt(beneficiaryId);
            if (block.timestamp < at) revert ClaimWaitingPeriodNotElapsed(at);
        }
    }
    function _authorizedPayout() internal view virtual returns (address payout) {
        if (fixedPayout != address(0)) return fixedPayout;
        if (!IProceedsBeneficiaryRegistry(proceedsRegistry).isVerified(beneficiaryId)) revert NotPayoutAddress();
        return IProceedsBeneficiaryRegistry(proceedsRegistry).payoutAddress(beneficiaryId);
    }
    function _payout() internal view returns (address payout) {
        payout = _authorizedPayout();
        if (msg.sender != payout) revert NotPayoutAddress();
    }
}
