//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {ContentRegistry} from "../content-funding/ContentRegistry.sol";

contract ProspectiveBeneficiaryRegistryHarness {
    mapping(bytes32 => address) public payoutAddress;
    mapping(bytes32 => bool) public isVerified;
    mapping(bytes32 => uint256) public claimWithdrawableAt;
    function setChannel(bytes32 id, address payout, bool verified) external { payoutAddress[id] = payout; isVerified[id] = verified; }
}

contract RegistrarAuthorityHarness {
    ContentRegistry public immutable registry;
    address public factory;
    constructor(address registryAddress) { registry = ContentRegistry(registryAddress); }
    function setFactory(address value) external { factory = value; }
    function authorizeMaterializedRegistrar(address registrar) external {
        require(msg.sender == factory);
        registry.setRegistrar(registrar, true);
    }
}
