// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @dev Signature-free account for EntryPoint v0.6 integration tests only.
///      The unpacked UserOperation must match eth-infinitism v0.6 so the
///      real EntryPoint's validateUserOp selector hits this function.
contract GasTankTestAccountV06 {
  struct UserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    uint256 callGasLimit;
    uint256 verificationGasLimit;
    uint256 preVerificationGas;
    uint256 maxFeePerGas;
    uint256 maxPriorityFeePerGas;
    bytes paymasterAndData;
    bytes signature;
  }

  function validateUserOp(UserOperation calldata, bytes32, uint256) external pure returns (uint256) {
    return 0;
  }

  function execute(address target, uint256 value, bytes calldata data) external {
    (bool ok,) = target.call{value: value}(data);
    require(ok, "execution failed");
  }
}
