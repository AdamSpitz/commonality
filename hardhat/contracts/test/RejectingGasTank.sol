// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @notice DeployerGasTank stand-in that accepts funding configuration but refuses to credit anyone.
contract RejectingGasTank {
  error FundingRejected();

  function fundTank(address) external payable {
    revert FundingRejected();
  }
}
