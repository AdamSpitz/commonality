// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IPaymaster} from "@account-abstraction/contracts/interfaces/IPaymaster.sol";
import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {PackedUserOperation} from "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {PaymasterV06Stake} from "./PaymasterV06Stake.sol";

/// @dev v0.7 adapter base with owner-controlled stake, but no owner withdrawal
///      of sponsor deposits. Concrete faces release deposits only to their vault.
abstract contract VaultPaymaster is IPaymaster, PaymasterV06Stake {
  error NotFromEntryPoint();
  error InvalidEntryPoint();

  constructor(IEntryPoint ep) PaymasterV06Stake(ep) {
    if (!IERC165(address(ep)).supportsInterface(type(IEntryPoint).interfaceId)) revert InvalidEntryPoint();
  }

  function validatePaymasterUserOp(PackedUserOperation calldata op, bytes32 hash, uint256 maxCost)
    external returns (bytes memory context, uint256 validationData)
  {
    if (msg.sender != address(entryPoint)) revert NotFromEntryPoint();
    return _validatePaymasterUserOp(op, hash, maxCost);
  }

  function postOp(PostOpMode mode, bytes calldata context, uint256 cost, uint256 fee) external {
    if (msg.sender != address(entryPoint)) revert NotFromEntryPoint();
    _postOp(mode, context, cost, fee);
  }

  function _validatePaymasterUserOp(PackedUserOperation calldata op, bytes32 hash, uint256 maxCost)
    internal virtual returns (bytes memory, uint256);

  /// @dev The quoted cost passed here is not the final fee. Faces record the action and settle after the unused fee is back.
  function _postOp(PostOpMode, bytes calldata, uint256, uint256) internal virtual {}

  function deposit() external payable { entryPoint.depositTo{value: msg.value}(address(this)); }
  function getDeposit() external view returns (uint256) { return entryPoint.balanceOf(address(this)); }
}
