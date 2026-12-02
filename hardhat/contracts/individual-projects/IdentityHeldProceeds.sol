//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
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
error ClaimWindowStillOpen(uint256 opensAt);
error ClaimWaitingPeriodNotElapsed(uint256 withdrawableAt);
error NothingToReclaim();

/**
 * @notice Keeps successful proceeds in this contract until its recipient claims
 *         them, refuses them, or the unclaimed window elapses.
 * @dev For an unresolved beneficiary identity, the registry is read at claim time.
 *      For a fixed recipient, the authorized payout address is set at creation.
 */
abstract contract IdentityHeldProceeds is MultiERC1155AssuranceContract {
    using SafeERC20 for IERC20;

    address public immutable proceedsRegistry;
    bytes32 public immutable beneficiaryId;
    address internal immutable fixedPayout;
    uint256 public immutable unclaimedProceedsWindow;

    uint256 internal succeededAt;
    bool internal acceptanceClosed;
    bool internal surplusReturnOpen;
    uint256 internal surplusSnapshot;
    uint256 internal surplusSupplySnapshot;
    mapping(address => uint256) internal principalReturned;

    event SuccessNoted(uint256 succeededAt);
    event ProceedsClaimed(bytes32 indexed beneficiaryId, address indexed to, uint256 amount);
    event ProceedsRefused(bytes32 indexed beneficiaryId, address indexed payout);
    event SurplusReturnOpened(uint256 surplus, uint256 supply);
    event SurplusReclaimed(address indexed holder, uint256 amount);

    constructor(
        address owner,
        address paymentToken,
        address erc1155Addr,
        string memory projectMetadataCid,
        address registry,
        bytes32 _beneficiaryId,
        address _fixedPayout,
        uint256 window,
        bool unboundPayout
    ) MultiERC1155AssuranceContract(owner, _fixedPayout == address(0) ? address(this) : _fixedPayout, paymentToken, erc1155Addr, projectMetadataCid) {
        if (window == 0 || (!unboundPayout && _fixedPayout == address(0) && registry == address(0))) revert InvalidProceedsRegistry();
        proceedsRegistry = registry;
        beneficiaryId = _beneficiaryId;
        fixedPayout = _fixedPayout;
        unclaimedProceedsWindow = window;
    }

    function noteSuccess() public {
        if (succeededAt != 0) return;
        requireAssuranceContractHasSucceeded();
        succeededAt = block.timestamp;
        emit SuccessNoted(succeededAt);
    }

    function withdraw() external override {
        revert UseClaim();
    }

    function claim() external nonReentrant {
        address payout = _payout();
        if (acceptanceClosed) revert AcceptanceClosed();
        noteSuccess();
        uint256 closedAt = succeededAt + unclaimedProceedsWindow;
        if (block.timestamp >= closedAt) revert ClaimWindowElapsed(closedAt);
        if (fixedPayout == address(0) && proceedsRegistry != address(0)) {
            uint256 withdrawableAt = IProceedsBeneficiaryRegistry(proceedsRegistry).claimWithdrawableAt(beneficiaryId);
            if (block.timestamp < withdrawableAt) revert ClaimWaitingPeriodNotElapsed(withdrawableAt);
        }
        uint256 value = withdrawableRecipientBalance();
        if (value == 0) revert NothingToClaim();
        emit ProceedsClaimed(beneficiaryId, payout, value);
        IERC20(paymentToken).safeTransfer(payout, value);
    }

    function refuse() external nonReentrant {
        address payout = _payout();
        if (acceptanceClosed) revert AcceptanceClosed();
        acceptanceClosed = true;
        emit ProceedsRefused(beneficiaryId, payout);
        if (_hasSucceeded()) {
            noteSuccess();
            _openSurplusReturn();
        }
    }

    /**
     * @notice After a refusal, or the unclaimed window, take back what you paid.
     * @dev This is your own contribution, not a slice of everyone else's. Money a
     *      later donor already returned to you is not paid again. Reimbursement
     *      reserves stay reserved for that withdrawal.
     */
    function reclaimUnclaimedShare() external nonReentrant {
        if (!surplusReturnOpen) {
            if (acceptanceClosed && !_hasSucceeded()) revert NothingToReclaim();
            noteSuccess();
            uint256 opensAt = succeededAt + unclaimedProceedsWindow;
            if (block.timestamp < opensAt) revert ClaimWindowStillOpen(opensAt);
            acceptanceClosed = true;
            _openSurplusReturn();
        }
        uint256 earned = reimbursementsWithdrawn[msg.sender] + withdrawableReimbursements(msg.sender);
        uint256 already = principalReturned[msg.sender];
        uint256 paid = grossContributions[msg.sender];
        uint256 owed = paid > earned + already ? paid - earned - already : 0;
        uint256 available = withdrawableRecipientBalance();
        uint256 amount = owed < available ? owed : available;
        if (amount == 0) revert NothingToReclaim();
        principalReturned[msg.sender] = already + amount;
        emit SurplusReclaimed(msg.sender, amount);
        IERC20(paymentToken).safeTransfer(msg.sender, amount);
    }

    function _reimbursementClaimsFrozen() internal view override returns (bool) {
        return surplusReturnOpen;
    }

    function requireRetroactiveDonationAllowed() internal view override {
        if (surplusReturnOpen) revert AcceptanceClosed();
    }

    function requireBuyingAllowed() internal view override {
        if (acceptanceClosed || surplusReturnOpen) revert AcceptanceClosed();
        if (succeededAt != 0 && block.timestamp >= succeededAt + unclaimedProceedsWindow) {
            revert ClaimWindowElapsed(succeededAt + unclaimedProceedsWindow);
        }
        super.requireBuyingAllowed();
    }

    function requireRefundsAllowed() internal view override {
        if (acceptanceClosed && !_hasSucceeded()) return;
        super.requireRefundsAllowed();
    }

    /// @dev Fixed and registry projects keep this resolution. A ticket overrides it.
    function _authorizedPayout() internal view virtual returns (address payout) {
        if (fixedPayout != address(0)) {
            payout = fixedPayout;
        } else {
            if (!IProceedsBeneficiaryRegistry(proceedsRegistry).isVerified(beneficiaryId)) revert NotPayoutAddress();
            payout = IProceedsBeneficiaryRegistry(proceedsRegistry).payoutAddress(beneficiaryId);
        }
    }

    function _payout() internal view returns (address payout) {
        payout = _authorizedPayout();
        if (msg.sender != payout) revert NotPayoutAddress();
    }

    function _openSurplusReturn() internal {
        surplusReturnOpen = true;
        surplusSnapshot = withdrawableRecipientBalance();
        surplusSupplySnapshot = totalSupply();
        emit SurplusReturnOpened(surplusSnapshot, surplusSupplySnapshot);
    }
}
