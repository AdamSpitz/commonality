// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

interface IReimbursementPools {
    function reimbursementAccountingVersion() external view returns (uint256);
    function P(uint256 poolId) external view returns (uint256);
    function redeemPoolSharesTo(address to, uint256 shares) external returns (uint256);
}

/// @notice Optional assurance-specific capability, separate from buying receipts.
interface IAssuranceReimbursement {
    function totalEarlyContributions() external view returns (uint256);
    function totalRetroReceived() external view returns (uint256);
    function withdrawReimbursementTo(address to, uint256 amount) external;
}

/// @notice Capability detection and the immutable legacy markets' ratio formula.
/// Modern pool notes use checkpoints in PoolNoteAccounting, including on splits.
library AssuranceReimbursement {
    function earnedLegacy(address market, uint256 contribution) internal view returns (uint256) {
        IAssuranceReimbursement pool = IAssuranceReimbursement(market);
        uint256 totalBasis = pool.totalEarlyContributions();
        return totalBasis == 0 ? 0 : contribution * pool.totalRetroReceived() / totalBasis;
    }

    function isPool(address market) internal view returns (bool) {
        (bool ok, bytes memory result) = market.staticcall(abi.encodeCall(IReimbursementPools.reimbursementAccountingVersion, ()));
        return ok && result.length == 32 && abi.decode(result, (uint256)) == 2;
    }

}
