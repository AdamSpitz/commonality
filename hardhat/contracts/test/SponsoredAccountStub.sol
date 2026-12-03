// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @notice Code stand-in for an allowed sponsored wallet in tests.
contract SponsoredAccountStub {
  function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
    return 0xf23a6e61;
  }

  function onERC1155BatchReceived(
    address,
    address,
    uint256,
    uint256[] calldata,
    uint256[] calldata,
    bytes calldata
  ) external pure returns (bytes4) {
    return 0xbc197c81;
  }
}
