// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @dev Bound sponsored fees without reading GASPRICE or BASEFEE, which are
///      forbidden during validation by ERC-7562. These bounds limit exposure;
///      they do not replace trusted-account policy or per-operation budgets.
///
///      Also sizes the buffer charged on top of the cost the EntryPoint reports
///      to postOp. That report leaves out gas the EntryPoint adds afterwards
///      (postOp itself, its own bookkeeping, and on v0.7 a 10% penalty on unused
///      execution gas). We overcharge that tail instead of trusting an off-chain
///      reporter, so one sponsor's operation is never paid from another
///      sponsor's balance. See specs/decisions/0032-sponsored-gas-postop-buffer.md.
library SponsoredGasFees {
  error SponsoredGasFeeTooHigh();
  error SponsoredPostOpGasTooLow(uint256 provided, uint256 minimum);

  /// @dev Upper bound on gas the EntryPoint spends from just before our postOp
  ///      until it fixes the final charge, excluding the v0.7 penalty. Covers our
  ///      postOp plus the vault settlement. Tests assert real usage stays below.
  uint256 internal constant POST_OP_GAS = 80_000;
  uint256 private constant PENALTY_PERCENT = 10;

  function validate(uint256 maxFee, uint256 priorityFee) internal pure {
    if (maxFee > 100 gwei || priorityFee > 2 gwei || priorityFee > maxFee) {
      revert SponsoredGasFeeTooHigh();
    }
  }

  /// @dev v0.7: the penalty is 10% of unused (callGasLimit + paymasterPostOpGasLimit),
  ///      so 10% of the full limits is a safe ceiling for it.
  ///      Require at least the settlement budget before reserving sponsor funds.
  function extraGasV07(uint256 callGasLimit, uint256 postOpGasLimit) internal pure returns (uint256) {
    if (postOpGasLimit < POST_OP_GAS) revert SponsoredPostOpGasTooLow(postOpGasLimit, POST_OP_GAS);
    return POST_OP_GAS + ((callGasLimit + postOpGasLimit) * PENALTY_PERCENT + 99) / 100;
  }

  /// @dev v0.6 has no unused-gas penalty.
  function extraGasV06() internal pure returns (uint256) {
    return POST_OP_GAS;
  }

  /// @dev v0.6 does not pass the price to postOp; recompute it as the EntryPoint does.
  function priceV06(uint256 maxFee, uint256 priorityFee) internal view returns (uint256) {
    uint256 price = priorityFee + block.basefee;
    return price < maxFee ? price : maxFee;
  }
}
