// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @dev Bound sponsored fees without reading GASPRICE or BASEFEE, which are
///      forbidden during validation by ERC-7562. These bounds limit exposure;
///      they do not replace trusted-account policy or per-operation budgets.
library SponsoredGasFees {
  error SponsoredGasFeeTooHigh();

  function validate(uint256 maxFee, uint256 priorityFee) internal pure {
    if (maxFee > 100 gwei || priorityFee > 2 gwei || priorityFee > maxFee) {
      revert SponsoredGasFeeTooHigh();
    }
  }
}
