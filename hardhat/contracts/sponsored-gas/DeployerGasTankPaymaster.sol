// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {VaultPaymaster} from "./VaultPaymaster.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {DeployerGasTank} from "./DeployerGasTank.sol";
import {SponsoredGasFees} from "./SponsoredGasFees.sol";

/// @title DeployerGasTankPaymaster
/// @notice EntryPoint v0.7 adapter. Policy and ETH live on the vault.
contract DeployerGasTankPaymaster is VaultPaymaster {
  uint256 private constant PAYMASTER_HEADER_LENGTH = 52;
  uint256 private constant ADDRESS_BYTES = 20;

  DeployerGasTank public immutable vault;

  error InvalidPaymasterDataLength(uint256 length);
  error InvalidVault();

  constructor(IEntryPoint entryPoint_, DeployerGasTank vault_) VaultPaymaster(entryPoint_) {
    if (address(vault_) == address(0)) revert InvalidVault();
    vault = vault_;
  }

  function releaseDeposit(uint256 amount) external {
    if (msg.sender != address(vault)) revert InvalidVault();
    entryPoint.withdrawTo(payable(address(vault)), amount);
  }


  function _validatePaymasterUserOp(
    PackedUserOperation calldata userOp,
    bytes32,
    uint256 maxCost
  ) internal override returns (bytes memory context, uint256 validationData) {
    SponsoredGasFees.validate(uint128(uint256(userOp.gasFees)), uint256(userOp.gasFees) >> 128);
    return (vault.validateDeployerUserOp(_decodeProject(userOp.paymasterAndData), userOp.sender, userOp.callData, maxCost), 0);
  }

  function _postOp(PostOpMode, bytes calldata context, uint256 actualGasCost, uint256) internal override {
    vault.debitDeployer(context, actualGasCost);
  }

  function _decodeProject(bytes calldata paymasterAndData) private pure returns (address project) {
    if (paymasterAndData.length != PAYMASTER_HEADER_LENGTH + ADDRESS_BYTES) {
      revert InvalidPaymasterDataLength(paymasterAndData.length);
    }
    project = address(bytes20(paymasterAndData[PAYMASTER_HEADER_LENGTH:PAYMASTER_HEADER_LENGTH + ADDRESS_BYTES]));
  }
}
