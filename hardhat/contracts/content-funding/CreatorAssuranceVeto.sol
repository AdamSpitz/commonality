//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ICancellableCondition} from "../individual-projects/CancellableCondition.sol";
import {BeneficiaryRegistry} from "./BeneficiaryRegistry.sol";

error OnlyChannelOwnerCanVeto();
error VetoWindowExpired();
error ContractNotThirdParty(bytes32 channelId, address contractAddress);
error ContractNotCreatedByFactory(address contractAddress);
error InvalidVetoWindowDuration();
error VetoWindowDurationCannotDecrease();
error ChannelNotCreatorControlled(bytes32 channelId);
error InvalidFactoryAddress();
error InvalidRegistryAddress();

interface ICreatorAssuranceContractFactory {
    function channelIdByContract(address contractAddress) external view returns (bytes32);
    function isThirdPartyCreated(address contractAddress) external view returns (bool);
    function contractCondition(address contractAddress) external view returns (address);
    function releaseContentOnFailure(address contractAddress) external;
}

/**
 * @title CreatorAssuranceVeto
 * @notice Content-only veto window and third-party success gate for one factory
 */
contract CreatorAssuranceVeto is Ownable {
    uint256 public constant MIN_VETO_WINDOW_DURATION = 1 days;
    uint256 public constant MAX_VETO_WINDOW_DURATION = 365 days;

    ICreatorAssuranceContractFactory public immutable factory;
    BeneficiaryRegistry public immutable beneficiaryRegistry;
    uint256 public vetoWindowDuration = 7 days;
    mapping(address contractAddress => uint256 timestamp) public contractCreatedAt;
    mapping(address condition => address contractAddress) public assuranceContractOfCondition;
    /// @notice `BeneficiaryRegistry.controlEpochCount` at registration. The veto window
    /// uses that epoch's start, not a later retake, and does not scan earlier epochs.
    mapping(address contractAddress => uint256 epoch) public controlEpochAtCreation;
    /// @notice Window length frozen at registration. Later increases of `vetoWindowDuration`
    /// apply only to contracts registered after the change.
    mapping(address contractAddress => uint256 duration) public vetoWindowDurationAtRegistration;

    event VetoWindowDurationUpdated(uint256 oldDuration, uint256 newDuration);
    event ThirdPartyContractRegistered(address indexed contractAddress, address indexed condition);
    event ContractVetoed(bytes32 indexed channelId, address indexed contractAddress);

    constructor(address _factory, address _beneficiaryRegistry, address owner_) Ownable(owner_) {
        if (_factory == address(0)) revert InvalidFactoryAddress();
        if (_beneficiaryRegistry == address(0)) revert InvalidRegistryAddress();
        factory = ICreatorAssuranceContractFactory(_factory);
        beneficiaryRegistry = BeneficiaryRegistry(_beneficiaryRegistry);
    }

    function setVetoWindowDuration(uint256 _duration) external onlyOwner {
        if (_duration < MIN_VETO_WINDOW_DURATION || _duration > MAX_VETO_WINDOW_DURATION) {
            revert InvalidVetoWindowDuration();
        }
        uint256 oldDuration = vetoWindowDuration;
        if (_duration < oldDuration) revert VetoWindowDurationCannotDecrease();
        vetoWindowDuration = _duration;
        emit VetoWindowDurationUpdated(oldDuration, _duration);
    }

    function registerThirdPartyContract(address contractAddress, address condition) external {
        if (msg.sender != address(factory)) revert ContractNotCreatedByFactory(contractAddress);
        if (contractAddress == address(0) || condition == address(0)) revert ContractNotCreatedByFactory(contractAddress);
        if (contractCreatedAt[contractAddress] != 0) revert ContractNotCreatedByFactory(contractAddress);
        contractCreatedAt[contractAddress] = block.timestamp;
        assuranceContractOfCondition[condition] = contractAddress;
        controlEpochAtCreation[contractAddress] = beneficiaryRegistry.controlEpochCount(
            factory.channelIdByContract(contractAddress)
        );
        vetoWindowDurationAtRegistration[contractAddress] = vetoWindowDuration;
        emit ThirdPartyContractRegistered(contractAddress, condition);
    }

    function canThirdPartyContractSucceed(bytes32 channelId) external view returns (bool) {
        address contractAddress = assuranceContractOfCondition[msg.sender];
        if (contractAddress == address(0)) return false;
        return _vetoWindowElapsed(channelId, contractAddress);
    }

    function _controlAnchor(bytes32 channelId, address contractAddress) private view returns (uint256) {
        return beneficiaryRegistry.controlEpochStartedAt(channelId, controlEpochAtCreation[contractAddress]);
    }

    function _vetoWindowElapsed(bytes32 channelId, address contractAddress) private view returns (bool) {
        if (!beneficiaryRegistry.isBeneficiaryControlled(channelId)) return false;
        uint256 anchor = _controlAnchor(channelId, contractAddress);
        // anchor 0 means that control epoch has not started.
        // slither-disable-next-line incorrect-equality
        if (anchor == 0) return false;
        return block.timestamp > anchor + vetoWindowDurationAtRegistration[contractAddress];
    }

    function vetoContract(address contractAddress) external {
        bytes32 channelId = factory.channelIdByContract(contractAddress);
        if (channelId == bytes32(0)) revert ContractNotCreatedByFactory(contractAddress);
        if (!beneficiaryRegistry.isBeneficiaryControlled(channelId)) {
            revert ChannelNotCreatorControlled(channelId);
        }
        if (msg.sender != beneficiaryRegistry.payoutAddress(channelId)) revert OnlyChannelOwnerCanVeto();
        if (!factory.isThirdPartyCreated(contractAddress)) {
            revert ContractNotThirdParty(channelId, contractAddress);
        }
        uint256 anchor = _controlAnchor(channelId, contractAddress);
        // slither-disable-next-line incorrect-equality
        if (anchor == 0 || block.timestamp > anchor + vetoWindowDurationAtRegistration[contractAddress]) {
            revert VetoWindowExpired();
        }

        address conditionAddress = factory.contractCondition(contractAddress);
        if (conditionAddress == address(0)) revert ContractNotCreatedByFactory(contractAddress);

        ICancellableCondition(conditionAddress).cancel();
        factory.releaseContentOnFailure(contractAddress);

        emit ContractVetoed(channelId, contractAddress);
    }
}
