// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

contract MockRegistryMarketFactory {
  address public immutable beneficiaryRegistry;
  mapping(address => bool) public isDeployedPrimaryMarket;

  constructor(address registry, address market) {
    beneficiaryRegistry = registry;
    isDeployedPrimaryMarket[market] = true;
  }
}
