// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {DeployerGasTank} from "./DeployerGasTank.sol";
import {IPaymasterV06} from "./IPaymasterV06.sol";
import {UserOperationV06} from "./UserOperationV06.sol";
import {PaymasterV06Stake} from "./PaymasterV06Stake.sol";
import {SponsoredGasFees} from "./SponsoredGasFees.sol";

/// @title DeployerGasTankPaymasterV06
/// @notice EntryPoint v0.6 adapter. Same vault as the v0.7 face.
contract DeployerGasTankPaymasterV06 is IPaymasterV06, PaymasterV06Stake {
  uint256 private constant PAYMASTER_V06_HEADER_LENGTH = 20;
  uint256 private constant ADDRESS_BYTES = 20;

  DeployerGasTank public immutable vault;

  error InvalidPaymasterDataLength(uint256 length);
  error InvalidVault();
  error NotFromEntryPoint();

  constructor(IEntryPoint entryPoint_, DeployerGasTank vault_) PaymasterV06Stake(entryPoint_) {
    if (address(entryPoint_) == address(0) || address(vault_) == address(0)) revert InvalidVault();
    vault = vault_;
  }

  function releaseDeposit(uint256 amount) external {
    if (msg.sender != address(vault)) revert InvalidVault();
    entryPoint.withdrawTo(payable(address(vault)), amount);
  }

  function validatePaymasterUserOp(
    UserOperationV06 calldata userOp,
    bytes32,
    uint256 maxCost
  ) external override returns (bytes memory context, uint256 validationData) {
    if (msg.sender != address(entryPoint)) revert NotFromEntryPoint();
    SponsoredGasFees.validate(userOp.maxFeePerGas, userOp.maxPriorityFeePerGas);
    bytes memory quote = vault.validateDeployerUserOp(_decodeProject(userOp.paymasterAndData), userOp.sender, userOp.callData, maxCost);
    return (abi.encode(quote, userOp.maxFeePerGas, userOp.maxPriorityFeePerGas), 0);
  }

  /// @dev Charges the reported cost plus a ceiling on what the EntryPoint adds after this call.
  function postOp(PostOpMode, bytes calldata context, uint256 actualGasCost) external override {
    if (msg.sender != address(entryPoint)) revert NotFromEntryPoint();
    (bytes memory quote, uint256 maxFee, uint256 priorityFee) = abi.decode(context, (bytes, uint256, uint256));
    uint256 price = SponsoredGasFees.priceV06(maxFee, priorityFee);
    vault.noteSponsoredGas(quote, actualGasCost + SponsoredGasFees.extraGasV06() * price);
  }

  function _decodeProject(bytes calldata paymasterAndData) private pure returns (address project) {
    if (paymasterAndData.length != PAYMASTER_V06_HEADER_LENGTH + ADDRESS_BYTES) {
      revert InvalidPaymasterDataLength(paymasterAndData.length);
    }
    project = address(bytes20(paymasterAndData[PAYMASTER_V06_HEADER_LENGTH:PAYMASTER_V06_HEADER_LENGTH + ADDRESS_BYTES]));
  }
}
