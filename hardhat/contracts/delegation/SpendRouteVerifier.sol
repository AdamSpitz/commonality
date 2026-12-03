// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

interface IRouteFactories {
  function primaryMarketFactoryCount() external view returns (uint256);
  function primaryMarketFactories(uint256 index) external view returns (address);
  function authorizedPrimaryMarketFactories(address factory) external view returns (bool);
}

interface IRouteFactory {
  function isDeployedPrimaryMarket(address market) external view returns (bool);
}

/// @dev Stateless route checks kept outside DelegatableNotes to preserve EIP-170 headroom.
contract SpendRouteVerifier {
  function _read(address target, bytes memory callData) private view returns (bytes32) {
    (bool ok, bytes memory data) = target.staticcall(callData);
    return ok && data.length == 32 ? bytes32(data) : bytes32(0);
  }

  function beneficiaryId(address market) public view returns (bytes32) {
    return _read(market, abi.encodeWithSignature("beneficiaryId()"));
  }

  function verifiedBeneficiaryId(address market) external view returns (bytes32) {
    bytes32 id = beneficiaryId(market);
    address recipient = address(uint160(uint256(_read(market, abi.encodeWithSignature("recipient()")))));
    address registry = address(uint160(uint256(_read(market, abi.encodeWithSignature("proceedsRegistry()")))));
    if (id == bytes32(0) || recipient == address(0) || recipient == market || registry == address(0)) return bytes32(0);
    IRouteFactories notes = IRouteFactories(msg.sender);
    for (uint256 i = 0; i < notes.primaryMarketFactoryCount(); i++) {
      address factory = notes.primaryMarketFactories(i);
      if (!notes.authorizedPrimaryMarketFactories(factory)) continue;
      if (_read(factory, abi.encodeWithSignature("beneficiaryRegistry()")) != bytes32(uint256(uint160(registry)))) continue;
      if (!IRouteFactory(factory).isDeployedPrimaryMarket(market)) continue;
      if (_read(registry, abi.encodeWithSignature("payoutAddress(bytes32)", id)) == bytes32(uint256(uint160(recipient)))) return id;
    }
    return bytes32(0);
  }
}
