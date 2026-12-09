//SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {CreatorAssuranceContract, CreatorAssuranceDeployer, ICreatorAssuranceContract} from "./CreatorAssuranceContract.sol";
import {ContentRegistry} from "./ContentRegistry.sol";
import {BeneficiaryRegistry} from "./BeneficiaryRegistry.sol";
import {BeneficiaryEscrow} from "./BeneficiaryEscrow.sol";
import {PremintingERC1155, PremintingERC1155Clone} from "../utils/PremintingERC1155.sol";
import {PremintingERC1155Factory} from "../individual-projects/ProjectFactory.sol";
import {ValueThresholdCondition} from "../individual-projects/ValueThresholdCondition.sol";
import {ValueThresholdConditionFactory} from "../individual-projects/ProjectFactory.sol";
import {CancellableCondition} from "../individual-projects/CancellableCondition.sol";
import {IAssuranceCondition} from "../individual-projects/IAssuranceCondition.sol";
import {CreatorAssuranceVeto} from "./CreatorAssuranceVeto.sol";

interface IDeployerGasTankEnrollment {
    function enrollFor(address deployer, address project) external;
}

error ArrayLengthMismatch();
error InvalidChannelId();
error InvalidContentIdSeparator();
error InvalidPaymentTokenAddress();
error InvalidDeployerAddress();
error ChannelCanonicalIdMismatch(bytes32 channelId, bytes32 canonicalChannelIdHash);
error BeneficiaryNotVerifiedOrControlled(bytes32 channelId);
error ChannelCreatorControlled(bytes32 channelId);
error InsufficientThirdPartyPurchase();
error ContentAlreadyRegisteredForContract(uint256 contentId);
error InvalidInitialPurchaseIndex(uint256 index);
error EmptyContentSuffix(uint256 index);
error ConditionNotFailed();
error NotCreatorContract(address contractAddress);
error OnlyChannelOwnerCanCreateCreatorContract(bytes32 channelId);
error InvalidFundingThreshold();
error InvalidFundingDeadline(uint256 deadline, uint256 currentTimestamp);
error ThresholdMustExceedInitialPurchase();
error ThirdPartyDeadlineTooLong(uint256 deadline, uint256 maxDeadline);
error ThirdPartyDeadlineTooShort(uint256 deadline, uint256 earliestSuccess);
error InvalidThirdPartyMaxDuration();
error InvalidProspectiveRoundFactory();
error OnlyProspectiveRoundFactory();
error PaymentTokenNotAllowed(address token);

interface IPaymentTokenRegistry {
    function isAllowed(address token) external view returns (bool);
}

/**
 * @title IContentRegistry
 * @notice Interface for the content registry used by the factory
 */
interface IContentRegistry {
    function contentContract(uint256 contentId) external view returns (address);
    function registerContent(uint256 contentId, address assuranceContract, string calldata canonicalId) external;
    function releaseContent(uint256 contentId) external;
    function isRegistered(uint256 contentId) external view returns (bool);
}

/**
 * @title CreatorAssuranceContractFactory
 * @notice Factory for creating CreatorAssuranceContracts with full project setup
 * @dev Orchestrates the creation of ERC1155 tokens, assurance contracts, and
 *      funding conditions in a single transaction. Supports both
 *      creator-initiated and third-party-initiated contracts. Third-party contracts
 *      use a CancellableCondition so the creator can veto them within a time window.
 *
 *      Token assumptions: The paymentToken must be a standard ERC-20 token with:
 *      - No assumed decimals (callers must use the token's own decimals)
 *      - No transfer fees or callbacks
 *      - No rebasing behavior
 *      - Standard transfer/transferFrom/approve interface
 *
 *      This implementation uses SafeERC20 for all token transfers to handle
 *      non-standard tokens that may not return boolean success values.
 */
contract CreatorAssuranceContractFactory is Ownable2Step {
    using SafeERC20 for IERC20;

    struct CreateContractParams {
        bytes32 channelId;
        string channelCanonicalId;
        string[] contentSuffixes;
        uint256[] supplies;
        uint256[] prices;
        uint256 threshold;
        uint256 deadline;
        string metadataCid;
        string erc1155MetadataUri;
        string erc1155ContractUri;
        uint256[] initialPurchaseIndices;
        uint256[] initialPurchaseCounts;
        address paymentToken;
    }

    struct BuiltContent {
        uint256[] ids;
        string[] canonicalIds;
    }

    struct ChannelCreationContext {
        bool verified;
        address channelOwner;
        address recipient;
    }

    /**
     * @notice Emitted when a new creator assurance contract is created
     * @param contractAddress The address of the created assurance contract
     * @param channelId The channel the contract is associated with
     * @param creator The address that created the contract
     * @param isThirdParty Whether the contract was created by a third party (not the channel owner)
     */
    event CreatorContractCreatedV2(
        address indexed contractAddress,
        bytes32 indexed channelId,
        address indexed creator,
        bool isThirdParty,
        address paymentToken
    );

    /**
     * @notice Emitted when the minimum third-party purchase amount is updated
     * @param oldValue The previous minimum purchase amount
     * @param newValue The new minimum purchase amount
     */
    event ThirdPartyMinPurchaseUpdated(uint256 oldValue, uint256 newValue);
    event ThirdPartyMaxDurationUpdated(uint256 oldValue, uint256 newValue);
    event ProspectiveRoundFactoryAuthorizationSet(address indexed factory, bool authorized);

    /// @notice The content registry for tracking content-to-contract mappings
    ContentRegistry public contentRegistry;
    /// @notice The channel registry for checking channel ownership and state
    BeneficiaryRegistry public beneficiaryRegistry;
    /// @notice The escrow contract for unclaimed channels
    /// @notice Retained so existing deployment wiring still constructs this factory.
    ///         New contracts do not deposit here.
    BeneficiaryEscrow public beneficiaryEscrow;
    uint256 public constant UNCLAIMED_PROCEEDS_WINDOW = 90 days;
    CreatorAssuranceDeployer public immutable assuranceDeployer;
    address public deployerGasTank;

    /// @notice Factory for creating ERC1155 token contracts
    PremintingERC1155Factory public immutable erc1155Factory;
    /// @notice Factory for creating ETH threshold condition contracts
    ValueThresholdConditionFactory public immutable conditionFactory;
    /// @notice The separator character used in canonical content IDs (e.g. "/")
    string public contentIdSeparator;
    /// @notice Allowlist of settlement tokens. A channel may have campaigns in more than one allowed token.
    IPaymentTokenRegistry public immutable paymentTokenRegistry;
    mapping(address token => uint256 minimum) public thirdPartyMinPurchaseFor;
    /// @notice Maps contract address to the channel it belongs to
    mapping(address => bytes32) public channelIdByContract;
    /// @notice Whether a contract was created by a third party (not the channel owner)
    mapping(address => bool) public isThirdPartyCreated;
    mapping(address => bool) public isAuthorizedProspectiveRoundFactory;
    /// @notice Maps contract address to its condition contract
    mapping(address => address) public contractCondition;
    /// @notice Maps contract address to its ERC1155 token contract
    mapping(address => address) public contractERC1155;

    /// @notice Minimum initial purchase required for third-party contract creation
    /// @dev Default is 1 unit of the settlement token (e.g., 1 USDC for 6-decimal tokens).
    ///      This is intentionally small; the owner should configure this appropriately for the
    ///      specific payment token being used via setThirdPartyMinPurchase().
    uint256 public thirdPartyMinPurchase = 1;

    /// @notice Maximum duration from creation to deadline for third-party contracts.
    /// @dev Defaults to 14 days, leaving time beyond the default 7-day veto window.
    uint256 public thirdPartyMaxDuration = 14 days;

    /// @notice Content-only veto/success-gate module for third-party contracts
    CreatorAssuranceVeto public immutable contentVeto;

    /**
     * @notice Initializes the factory with all required dependency addresses
     * @param _contentRegistry The content registry contract
     * @param _beneficiaryRegistry The channel registry contract
     * @param _beneficiaryEscrow The channel escrow contract
     * @param _erc1155Factory The ERC1155 token factory
     * @param _conditionFactory The ETH threshold condition factory
     * @param _paymentTokenRegistry Owner-managed settlement-token allowlist
     * @param _contentIdSeparator The single-character separator for canonical content IDs
     */
    constructor(
        address _contentRegistry,
        address _beneficiaryRegistry,
        address _beneficiaryEscrow,
        address _erc1155Factory,
        address _conditionFactory,
        address _paymentTokenRegistry,
        string memory _contentIdSeparator,
        address _assuranceDeployer
    ) Ownable(msg.sender) {
        if (bytes(_contentIdSeparator).length != 1) revert InvalidContentIdSeparator();
        if (_paymentTokenRegistry == address(0)) revert InvalidPaymentTokenAddress();
        if (_assuranceDeployer == address(0)) revert InvalidDeployerAddress();
        assuranceDeployer = CreatorAssuranceDeployer(_assuranceDeployer);
        contentRegistry = ContentRegistry(_contentRegistry);
        beneficiaryRegistry = BeneficiaryRegistry(_beneficiaryRegistry);
        beneficiaryEscrow = BeneficiaryEscrow(_beneficiaryEscrow);
        erc1155Factory = PremintingERC1155Factory(_erc1155Factory);
        conditionFactory = ValueThresholdConditionFactory(_conditionFactory);
        paymentTokenRegistry = IPaymentTokenRegistry(_paymentTokenRegistry);
        contentIdSeparator = _contentIdSeparator;
        contentVeto = new CreatorAssuranceVeto(address(this), _beneficiaryRegistry, msg.sender);
    }

    /**
     * @notice Update the minimum initial purchase required for third-party contracts
     * @dev Only callable by the contract owner
     * @param _minPurchase The new minimum purchase amount in wei
     */
    function setThirdPartyMinPurchase(uint256 _minPurchase) external onlyOwner {
        uint256 oldValue = thirdPartyMinPurchase;
        thirdPartyMinPurchase = _minPurchase;
        emit ThirdPartyMinPurchaseUpdated(oldValue, _minPurchase);
    }

    /// @notice Per-token override of the third-party minimum. Zero means use `thirdPartyMinPurchase`.
    function setThirdPartyMinPurchaseFor(address token, uint256 minimum) external onlyOwner {
        thirdPartyMinPurchaseFor[token] = minimum;
    }

    function minPurchaseFor(address token) public view returns (uint256) {
        uint256 specific = thirdPartyMinPurchaseFor[token];
        return specific == 0 ? thirdPartyMinPurchase : specific;
    }

    /**
     * @notice Update the maximum duration for third-party contract deadlines.
     * @dev Only callable by the contract owner. A bounded duration limits cheap content-ID squatting.
     */
    function setThirdPartyMaxDuration(uint256 _maxDuration) external onlyOwner {
        if (_maxDuration == 0) revert InvalidThirdPartyMaxDuration();
        uint256 oldValue = thirdPartyMaxDuration;
        thirdPartyMaxDuration = _maxDuration;
        emit ThirdPartyMaxDurationUpdated(oldValue, _maxDuration);
    }

    function setProspectiveRoundFactoryAuthorization(address factory, bool authorized) external onlyOwner {
        if (factory == address(0)) revert InvalidProspectiveRoundFactory();
        if (isAuthorizedProspectiveRoundFactory[factory] == authorized) return;
        isAuthorizedProspectiveRoundFactory[factory] = authorized;
        contentRegistry.setRegistrar(factory, authorized);
        emit ProspectiveRoundFactoryAuthorizationSet(factory, authorized);
    }

    /// @notice Tank that creation enrolls this factory's caller into. Zero skips enrollment.
    function setDeployerGasTank(address tank) external onlyOwner {
        deployerGasTank = tank;
    }

    /// @notice Allow another factory (ordinary projects) to reserve work in this registry.

    function setWorkRegistrar(address registrar, bool allowed) external onlyOwner {
        if (registrar == address(0)) revert InvalidProspectiveRoundFactory();
        contentRegistry.setRegistrar(registrar, allowed);
    }

    function authorizeMaterializedRegistrar(address registrar) external {
        if (!isAuthorizedProspectiveRoundFactory[msg.sender]) revert OnlyProspectiveRoundFactory();
        contentRegistry.setRegistrar(registrar, true);
    }

    /**
     * @notice Returns whether this factory deployed a primary market contract.
     * @dev Used by DelegatableNotes factory authorization. Creator contracts conform
     *      to the ERC1155PrimaryMarket purchase interface.
     */
    function isDeployedPrimaryMarket(address primaryMarket) external view returns (bool) {
        return channelIdByContract[primaryMarket] != bytes32(0);
    }

    /**
     * @notice Create a complete assurance contract as the verified channel owner.
     * @param params Contract, content, pricing, metadata, and optional initial purchase details.
     * @return The address of the created CreatorAssuranceContract
     */
    function createCreatorContract(CreateContractParams calldata params) external returns (address) {
        _validateFundingTerms(params.threshold, params.deadline);
        BuiltContent memory content = _validateAndBuildContent(params);
        uint256 initialPurchaseValue = _calculateInitialPurchaseValue(params);
        ChannelCreationContext memory channel = _validateCreatorContract(params.channelId);
        return _deployContract(params, content, channel, false, initialPurchaseValue);
    }

    /**
     * @notice Create a complete assurance contract for an unclaimed or verified channel as a third party.
     * @dev Verified-channel third-party contracts use a CancellableCondition so the creator can veto them.
     * @param params Contract, content, pricing, metadata, and required initial purchase details.
     * @return The address of the created CreatorAssuranceContract
     */
    function createThirdPartyContract(CreateContractParams calldata params) external returns (address) {
        _validateFundingTerms(params.threshold, params.deadline);
        BuiltContent memory content = _validateAndBuildContent(params);
        uint256 initialPurchaseValue = _calculateInitialPurchaseValue(params);
        ChannelCreationContext memory channel = _validateThirdPartyContract(params, initialPurchaseValue);
        return _deployContract(params, content, channel, true, initialPurchaseValue);
    }

    function _validateFundingTerms(uint256 threshold, uint256 deadline) private view {
        if (threshold == 0) revert InvalidFundingThreshold();
        if (deadline <= block.timestamp) revert InvalidFundingDeadline(deadline, block.timestamp);
    }

    function _validateAndBuildContent(
        CreateContractParams calldata params
    ) private view returns (BuiltContent memory content) {
        if (
            params.contentSuffixes.length != params.supplies.length
                || params.contentSuffixes.length != params.prices.length
                || params.initialPurchaseIndices.length != params.initialPurchaseCounts.length
        ) {
            revert ArrayLengthMismatch();
        }

        if (params.channelId == bytes32(0)) revert InvalidChannelId();
        _validateChannel(params.channelCanonicalId);

        bytes32 canonicalChannelIdHash = keccak256(bytes(params.channelCanonicalId));
        if (canonicalChannelIdHash != params.channelId) {
            revert ChannelCanonicalIdMismatch(params.channelId, canonicalChannelIdHash);
        }

        content.ids = new uint256[](params.contentSuffixes.length);
        content.canonicalIds = new string[](params.contentSuffixes.length);
        for (uint256 i = 0; i < params.contentSuffixes.length; i++) {
            (uint256 contentId, string memory canonicalId) = _buildContentId(
                params.channelCanonicalId,
                params.contentSuffixes[i],
                i
            );
            if (contentRegistry.isRegistered(contentId)) {
                revert ContentAlreadyRegisteredForContract(contentId);
            }
            content.ids[i] = contentId;
            content.canonicalIds[i] = canonicalId;
        }
    }

    function _validateCreatorContract(
        bytes32 channelId
    ) private view returns (ChannelCreationContext memory channel) {
        channel.verified = beneficiaryRegistry.isVerified(channelId);
        channel.channelOwner = channel.verified
            ? beneficiaryRegistry.payoutAddress(channelId)
            : address(0);

        if (!channel.verified) {
            revert BeneficiaryNotVerifiedOrControlled(channelId);
        }
        if (msg.sender != channel.channelOwner) {
            revert OnlyChannelOwnerCanCreateCreatorContract(channelId);
        }
        channel.recipient = channel.channelOwner;
    }

    function _validateThirdPartyContract(
        CreateContractParams calldata params,
        uint256 initialPurchaseValue
    ) private view returns (ChannelCreationContext memory channel) {
        channel.verified = beneficiaryRegistry.isVerified(params.channelId);
        bool creatorControlled = beneficiaryRegistry.isBeneficiaryControlled(params.channelId);
        channel.channelOwner = channel.verified
            ? beneficiaryRegistry.payoutAddress(params.channelId)
            : address(0);

        if (creatorControlled) {
            revert ChannelCreatorControlled(params.channelId);
        }
        if (initialPurchaseValue < minPurchaseFor(params.paymentToken)) {
            revert InsufficientThirdPartyPurchase();
        }
        uint256 maxDeadline = block.timestamp + thirdPartyMaxDuration;
        if (params.deadline > maxDeadline) {
            revert ThirdPartyDeadlineTooLong(params.deadline, maxDeadline);
        }
        // Control cannot start before creation. Success is strictly after the
        // veto window and strictly before the deadline, leaving at least one
        // valid timestamp. Later control or a longer window can still cause failure.
        uint256 earliestSuccess = block.timestamp + contentVeto.vetoWindowDuration() + 1;
        if (params.deadline <= earliestSuccess) {
            revert ThirdPartyDeadlineTooShort(params.deadline, earliestSuccess);
        }
        // Third-party contracts must not become successful during creation. Otherwise an unclaimed
        // channel's content IDs can remain squatted indefinitely because the funding condition will
        // never fail and release them after the deadline.
        if (params.threshold <= initialPurchaseValue) {
            revert ThresholdMustExceedInitialPurchase();
        }
        channel.recipient = channel.verified ? channel.channelOwner : address(beneficiaryEscrow);
    }

    function _deployContract(
        CreateContractParams calldata params,
        BuiltContent memory content,
        ChannelCreationContext memory channel,
        bool isThirdParty,
        uint256 initialPurchaseValue
    ) private returns (address) {
        address paymentToken = params.paymentToken;
        if (!paymentTokenRegistry.isAllowed(paymentToken)) revert PaymentTokenNotAllowed(paymentToken);

        PremintingERC1155 erc1155 = erc1155Factory.createPremintingERC1155(
            address(this),
            params.erc1155MetadataUri,
            params.erc1155ContractUri
        );

        // Securities-redesign content contracts intentionally do not deploy a per-project
        // secondary marketplace. Receipt tokens are non-transferable; later donations use
        // the reimbursement flow instead of resale.
        CreatorAssuranceContract ac = assuranceDeployer.deploy(
            address(this),
            paymentToken,
            address(erc1155),
            params.metadataCid,
            params.channelId,
            address(beneficiaryRegistry),
            UNCLAIMED_PROCEEDS_WINDOW
        );

        address conditionAddress;
        if (isThirdParty) {
            ValueThresholdCondition baseCondition = conditionFactory.createCondition(
                address(ac),
                params.threshold,
                params.deadline
            );
            CancellableCondition cancellableCondition = new CancellableCondition(
                address(baseCondition),
                address(contentVeto),
                address(contentVeto),
                params.channelId
            );
            conditionAddress = address(cancellableCondition);
            // Veto pins the next control epoch from this channel id. Set it before registration.
            channelIdByContract[address(ac)] = params.channelId;
            contentVeto.registerThirdPartyContract(address(ac), conditionAddress);
        } else {
            ValueThresholdCondition condition = conditionFactory.createCondition(
                address(ac),
                params.threshold,
                params.deadline
            );
            conditionAddress = address(condition);
        }

        ac.setCondition(IAssuranceCondition(conditionAddress));
        ac.setPricesERC1155(content.ids, params.prices);
        ac.setContentIds(content.ids);
        ac.setOwner(msg.sender);
        if (deployerGasTank != address(0)) {
            IDeployerGasTankEnrollment(deployerGasTank).enrollFor(msg.sender, address(ac));
        }

        erc1155.mintBatch(address(ac), content.ids, params.supplies);
        erc1155.setReceiptTransferBridge(address(ac), true);
        PremintingERC1155Clone(address(erc1155)).setReceiptOutcome(address(ac));
        erc1155.renounceOwnership();

        contentRegistry.registerWorks(content.canonicalIds, address(ac), conditionAddress, msg.sender);

        channelIdByContract[address(ac)] = params.channelId;
        isThirdPartyCreated[address(ac)] = isThirdParty;
        contractCondition[address(ac)] = conditionAddress;
        contractERC1155[address(ac)] = address(erc1155);
        if (initialPurchaseValue > 0) {
            IERC20(paymentToken).safeTransferFrom(msg.sender, address(this), initialPurchaseValue);
            IERC20(paymentToken).forceApprove(address(ac), initialPurchaseValue);
            ac.buyERC1155(
                msg.sender,
                address(erc1155),
                _initialPurchaseIds(content.ids, params.initialPurchaseIndices),
                params.initialPurchaseCounts,
                ""
            );
            IERC20(paymentToken).forceApprove(address(ac), 0);
        }

        emit CreatorContractCreatedV2(address(ac), params.channelId, msg.sender, isThirdParty, paymentToken);

        return address(ac);
    }

    /**
     * @notice Release content IDs from the registry when a contract's condition has failed
     * @dev Called by this factory during veto, or by anyone after the condition has failed.
     *      Releases all content IDs associated with the contract back to unregistered state.
     * @param contractAddress The address of the failed creator assurance contract
     */
    function releaseContentOnFailure(address contractAddress) external {
        bytes32 channelId = channelIdByContract[contractAddress];
        if (channelId == bytes32(0)) {
            revert NotCreatorContract(contractAddress);
        }

        address conditionAddr = contractCondition[contractAddress];
        IAssuranceCondition condition = IAssuranceCondition(conditionAddr);

        if (!condition.hasFailed()) {
            revert ConditionNotFailed();
        }

        uint256[] memory contentIds = ICreatorAssuranceContract(contractAddress).getContentIds();
        for (uint256 i = 0; i < contentIds.length; i++) {
            if (contentRegistry.contentContract(contentIds[i]) == contractAddress) {
                contentRegistry.releaseContent(contentIds[i]);
            }
        }
    }

    function _calculateInitialPurchaseValue(
        CreateContractParams calldata params
    ) private pure returns (uint256 totalValue) {
        for (uint256 i = 0; i < params.initialPurchaseIndices.length; i++) {
            uint256 purchaseIndex = params.initialPurchaseIndices[i];
            if (purchaseIndex >= params.prices.length) revert InvalidInitialPurchaseIndex(purchaseIndex);
            totalValue += params.prices[purchaseIndex] * params.initialPurchaseCounts[i];
        }
    }

    function _initialPurchaseIds(
        uint256[] memory contentIds,
        uint256[] calldata initialPurchaseIndices
    ) private pure returns (uint256[] memory ids) {
        ids = new uint256[](initialPurchaseIndices.length);
        for (uint256 i = 0; i < initialPurchaseIndices.length; i++) {
            uint256 purchaseIndex = initialPurchaseIndices[i];
            if (purchaseIndex >= contentIds.length) revert InvalidInitialPurchaseIndex(purchaseIndex);
            ids[i] = contentIds[purchaseIndex];
        }
    }

    function _buildContentId(
        string memory channelCanonicalId,
        string memory contentSuffix,
        uint256 index
    ) private view returns (uint256 contentId, string memory canonicalId) {
        if (bytes(contentSuffix).length == 0) revert EmptyContentSuffix(index);
        // Substack publication/slug uses "/". Other platforms use the factory separator.
        string memory separator = _startsWith(bytes(channelCanonicalId), bytes("substack:"))
            ? "/"
            : contentIdSeparator;
        bytes memory suffix = bytes(contentSuffix);
        for (uint256 i = 0; i < suffix.length; i++) {
            if (suffix[i] == bytes(separator)[0]) revert InvalidContentIdSeparator();
        }
        canonicalId = string.concat(channelCanonicalId, separator, contentSuffix);
        contentId = uint256(keccak256(bytes(canonicalId)));
    }

    function _validateChannel(string calldata canonical) private pure {
        bytes memory value = bytes(canonical);
        uint256 prefix = 0;
        if (value.length > 12 && keccak256(bytes(canonical[:12])) == keccak256("twitter:uid:")) prefix = 12;
        else if (value.length > 16 && keccak256(bytes(canonical[:16])) == keccak256("youtube:channel:")) prefix = 16;
        else if (value.length > 9 && keccak256(bytes(canonical[:9])) == keccak256("substack:")) prefix = 9;
        else revert InvalidChannelId();
        for (uint256 i = prefix; i < value.length; i++) {
            if (value[i] == ":" || value[i] == "/") revert InvalidChannelId();
        }
    }

    function _startsWith(bytes memory value, bytes memory prefix) private pure returns (bool) {
        if (value.length <= prefix.length) return false;
        for (uint256 i = 0; i < prefix.length; i++) {
            if (value[i] != prefix[i]) return false;
        }
        return true;
    }
}
