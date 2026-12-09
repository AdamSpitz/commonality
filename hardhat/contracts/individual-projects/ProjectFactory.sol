//SPDX-License-Identifier: MIT
// solhint-disable one-contract-per-file
pragma solidity 0.8.33;

import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {PremintingERC1155, PremintingERC1155Clone} from "../utils/PremintingERC1155.sol";
import {MultiERC1155AssuranceContract} from "./AssuranceContracts.sol";
import {BeneficiaryAssuranceContract} from "./BeneficiaryAssuranceContract.sol";
import {IAssuranceCondition} from "./IAssuranceCondition.sol";
import {ValueThresholdCondition} from "./ValueThresholdCondition.sol";
import {FixedControllerFactory} from "./FixedControllerFactory.sol";
import {ContentRegistry} from "../content-funding/ContentRegistry.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {WorkFundingCondition} from "./WorkFundingCondition.sol";
import {ClaimTicketFactory} from "./ClaimTicketFactory.sol";
import {ClaimTicketAssuranceContract} from "./ClaimTicketAssuranceContract.sol";
import {ProjectCreationFinalizer} from "./ProjectCreationFinalizer.sol";

interface IProjectBeneficiaryRegistry {
  function isVerified(bytes32 beneficiaryId) external view returns (bool);
  function isBeneficiaryControlled(bytes32 beneficiaryId) external view returns (bool);
  function payoutAddress(bytes32 beneficiaryId) external view returns (address);
}

interface IProjectBeneficiaryEscrow {
  function beneficiaryRegistry() external view returns (address);
}

interface IPaymentTokenRegistry {
  function isAllowed(address token) external view returns (bool);
}

interface IDeployerGasTankEnrollment {
  function enrollFor(address deployer, address project) external;
}

error PaymentTokenNotAllowed(address token);

error InvalidOwnerAddress();
error InvalidRecipientAddress();
error InvalidFactoryAddress();
error InvalidThreshold();
error InvalidDeadline();
error ThirdPartyDeadlineTooFar();
error EmptyTokenList();
error TokenArrayLengthMismatch();
error ZeroPrice();
error BeneficiaryPaymentTokenMismatch();
error BeneficiaryEscrowRegistryMismatch();
error UnknownProjectWork(address project);
error OnlyPayoutAddressCanCreateForControlledBeneficiary();
error ThirdPartyCustomConditionRequiresDeadline();
error DuplicateTransitAddress();
error InvalidTransitAddress();
error NotEnrollmentAdmin();

/**
 * @title PremintingERC1155Factory
 * @notice Factory contract for creating PremintingERC1155 token contracts.
 * @dev The default path uses ERC-1167 clones. Local Hardhat measurement with short
 *      IPFS URIs: 161,559 gas to create a clone versus 1,567,213 gas for a
 *      direct token deployment; a sample token transfer cost 2,679 more gas
 *      through the clone. This saves roughly 1.4m gas per token at creation,
 *      with break-even around 525 similar interactions. Re-measure the actual
 *      create/buy/refund mix before reversing the choice; these figures exclude
 *      the one-time factory deployment and Base's L1 data fee.
 *
 *      Both ProjectFactory and CreatorAssuranceContractFactory call the default
 *      method. To switch future tokens back to direct deployments, change their
 *      call sites to createPremintingERC1155Direct and redeploy the affected
 *      factories. Existing tokens cannot change deployment type.
 */
contract PremintingERC1155Factory {
  address public immutable implementation;

  constructor() {
    implementation = address(new PremintingERC1155Clone());
  }
  /**
   * @notice Emitted when a new PremintingERC1155 contract is created
   */
  event LazyGivingERC1155ContractCreated(address indexed erc1155);

  function createPremintingERC1155(
    address owner,
    string memory metadataURI,
    string memory contractURI
  ) public returns (PremintingERC1155) {
    address clone = Clones.clone(implementation);
    PremintingERC1155Clone(clone).initialize(owner, metadataURI, contractURI);
    PremintingERC1155 t = PremintingERC1155(clone);
    emit LazyGivingERC1155ContractCreated(address(t));
    return t;
  }

  /// @notice Alternative for callers that prefer cheaper ongoing token calls.
  /// @dev Emits the same event and returns the same interface as the clone path.
  function createPremintingERC1155Direct(
    address owner,
    string memory metadataURI,
    string memory contractURI
  ) public returns (PremintingERC1155) {
    PremintingERC1155 t = new PremintingERC1155(owner, metadataURI, contractURI);
    emit LazyGivingERC1155ContractCreated(address(t));
    return t;
  }
}

/**
 * @title BeneficiaryAssuranceDeployer
 * @notice Deployed once by {AssuranceContractFactory} so that factory's runtime
 *         code does not also carry this creation bytecode.
 */
contract BeneficiaryAssuranceDeployer {
  function create(
    address owner,
    address paymentToken,
    address erc1155Addr,
    string memory projectMetadataCid,
    bytes32 beneficiaryId,
    address registry,
    uint256 unclaimedWindow
  ) external returns (BeneficiaryAssuranceContract ac) {
    ac = new BeneficiaryAssuranceContract(
      owner, paymentToken, erc1155Addr, projectMetadataCid, beneficiaryId, registry, unclaimedWindow
    );
  }
}

/**
 * @title AssuranceContractFactory
 * @notice Factory contract for creating MultiERC1155AssuranceContract contracts
 */
contract AssuranceContractFactory {
  mapping(address => bool) public isDeployedPrimaryMarket;
  BeneficiaryAssuranceDeployer public immutable beneficiaryDeployer;

  event LazyGivingAssuranceContractCreated(address indexed assuranceContract);

  constructor() {
    beneficiaryDeployer = new BeneficiaryAssuranceDeployer();
  }

  function createAssuranceContract(
    address owner,
    address recipient,
    address paymentToken,
    address erc1155Addr,
    string memory projectMetadataCid
  ) public returns (MultiERC1155AssuranceContract) {
    MultiERC1155AssuranceContract ac = new MultiERC1155AssuranceContract(
      owner,
      recipient,
      paymentToken,
      erc1155Addr,
      projectMetadataCid
    );
    isDeployedPrimaryMarket[address(ac)] = true;
    emit LazyGivingAssuranceContractCreated(address(ac));
    return ac;
  }

  function createBeneficiaryAssuranceContract(
    address owner,
    address paymentToken,
    address erc1155Addr,
    string memory projectMetadataCid,
    bytes32 beneficiaryId,
    address registry,
    uint256 unclaimedWindow
  ) public returns (BeneficiaryAssuranceContract) {
    BeneficiaryAssuranceContract ac = beneficiaryDeployer.create(
      owner, paymentToken, erc1155Addr, projectMetadataCid, beneficiaryId, registry, unclaimedWindow
    );
    isDeployedPrimaryMarket[address(ac)] = true;
    emit LazyGivingAssuranceContractCreated(address(ac));
    return ac;
  }
}

/**
 * @title ValueThresholdConditionFactory
 * @notice Factory contract for creating ValueThresholdCondition contracts
 */
contract ValueThresholdConditionFactory {
  mapping(address => bool) public isDeployedCondition;

  event ValueThresholdConditionCreated(address indexed condition);

  function createCondition(
    address progressSource,
    uint256 threshold,
    uint256 deadline
  ) public returns (ValueThresholdCondition) {
    ValueThresholdCondition c = new ValueThresholdCondition(progressSource, threshold, deadline);
    isDeployedCondition[address(c)] = true;
    emit ValueThresholdConditionCreated(address(c));
    return c;
  }
}

/**
 * @title ProjectFactory
 * @notice Main entry point for creating a complete project (token,
 *         assurance contract, and assurance condition).
 *
 * @dev Trust note: whoever deploys ProjectFactory chooses the three factory addresses;
 *      users must trust the deployer that those factories are the real ones.
 *
 *      Token assumption: `paymentToken` must be a standard ERC-20 (no transfer
 *      fees, no rebasing, no callbacks). ProjectFactory does not enforce this;
 *      the project deployer must provide a compatible token.
 *
 *      Workflow: Creates token and assurance contract; deploys condition; sets
 *      condition and prices; transfers AC ownership; mints tokens; renounces
 *      token ownership. There is no secondary market: the securities redesign
 *      removed the transferable-instrument model in favor of the
 *      non-transferable receipt + reimbursement waterfall.
 */
contract ProjectFactory {
  PremintingERC1155Factory public immutable _premintingERC1155Factory;
  AssuranceContractFactory public immutable _assuranceFactory;
  ValueThresholdConditionFactory public immutable _conditionFactory;
  IProjectBeneficiaryRegistry public immutable beneficiaryRegistry;
  FixedControllerFactory public immutable fixedControllerFactory;
  ClaimTicketFactory public immutable claimTicketFactory;
  /// @notice Retained so existing deployment wiring still constructs this factory.
  ///         New projects do not deposit here.
  address public immutable beneficiaryEscrow;
  ContentRegistry public immutable workRegistry;
  address public deployerGasTank;
  address public immutable enrollmentAdmin;
  ProjectCreationFinalizer public immutable creationFinalizer;
  uint256 public constant UNCLAIMED_PROCEEDS_WINDOW = 90 days;
  /// @notice Longest end date a caller who is not the recipient may set.
  ///         The named person cannot reject the project until they have a payout address,
  ///         so this bound is what frees the reserved work titles.
  uint256 public constant MAX_THIRD_PARTY_PROJECT_DURATION = 365 days;
  mapping(address project => string[] workIds) private _projectWorkIds;
  /// @notice Work occupancy key. For a ticket project this is the transit address's wallet id for the life of the attempt. Redeem binds proceeds and work authority to the destination; it does not move or re-register these reservations. A later ticket or the destination's own wallet can still name the same real-world work.
  mapping(address project => bytes32 beneficiaryId) public workBeneficiaryOf;
  mapping(address project => address condition) public workConditionOf;
  mapping(address transit => address project) public ticketProjectOf;

  event ClaimTicketProjectCreated(address indexed project, address indexed transitAddress);

  /**
   * @notice Emitted once per createERC1155...() call, tying together the three
   *         contracts that make up a single project.
   */
  event ProjectCreated(
    address indexed deployer,
    address indexed token,
    address indexed assuranceContract,
    address condition
  );

  constructor(
    address erc1155Factory,
    address assuranceFactory,
    address conditionFactory,
    address _beneficiaryRegistry,
    address _beneficiaryEscrow,
    address _fixedControllerFactory,
    address _workRegistry,
    address _claimTicketFactory
  ) {
    if (erc1155Factory == address(0)) revert InvalidFactoryAddress();
    if (assuranceFactory == address(0)) revert InvalidFactoryAddress();
    if (conditionFactory == address(0)) revert InvalidFactoryAddress();
    if (_beneficiaryRegistry == address(0)) revert InvalidFactoryAddress();
    if (_beneficiaryEscrow == address(0)) revert InvalidFactoryAddress();
    if (_fixedControllerFactory == address(0)) revert InvalidFactoryAddress();
    if (_workRegistry == address(0)) revert InvalidFactoryAddress();
    if (_claimTicketFactory == address(0)) revert InvalidFactoryAddress();
    _premintingERC1155Factory = PremintingERC1155Factory(erc1155Factory);
    _assuranceFactory = AssuranceContractFactory(assuranceFactory);
    _conditionFactory = ValueThresholdConditionFactory(conditionFactory);
    beneficiaryRegistry = IProjectBeneficiaryRegistry(_beneficiaryRegistry);
    beneficiaryEscrow = _beneficiaryEscrow;
    fixedControllerFactory = FixedControllerFactory(_fixedControllerFactory);
    workRegistry = ContentRegistry(_workRegistry);
    claimTicketFactory = ClaimTicketFactory(_claimTicketFactory);
    if (IProjectBeneficiaryEscrow(_beneficiaryEscrow).beneficiaryRegistry() != _beneficiaryRegistry) {
      revert BeneficiaryEscrowRegistryMismatch();
    }
    enrollmentAdmin = msg.sender;
    creationFinalizer = new ProjectCreationFinalizer();
  }

  function setDeployerGasTank(address tank) external {
    if (msg.sender != enrollmentAdmin) revert NotEnrollmentAdmin();
    deployerGasTank = tank;
  }

  function _requirePaymentToken(address token) private view {
    if (!IPaymentTokenRegistry(address(fixedControllerFactory.paymentTokenRegistry())).isAllowed(token)) {
      revert PaymentTokenNotAllowed(token);
    }
  }

  struct CreateProjectParams {
    string metadataURI;
    string contractURI;
    address owner;
    address recipient;
    address paymentToken;
    string projectMetadataCid;
    uint256[] ids;
    uint256[] counts;
    uint256[] prices;
    string[] workIds;
    bytes32 beneficiaryId;
    uint256 deadline;
  }

  /**
   * @notice Creates a complete project setup with a ValueThreshold condition (the common case)
   */
  function createERC1155AndAssuranceContract(
    string memory metadataURI,
    string memory contractURI,
    address owner,
    address recipient,
    address paymentToken,
    uint256 threshold,
    uint256 deadline,
    string memory projectMetadataCid,
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices
  ) public returns (IERC1155, MultiERC1155AssuranceContract) {
    if (threshold == 0) revert InvalidThreshold();
    // slither-disable-next-line timestamp
    if (deadline <= block.timestamp) revert InvalidDeadline();

    CreateProjectParams memory params = CreateProjectParams({
      metadataURI: metadataURI,
      contractURI: contractURI,
      owner: owner,
      recipient: recipient,
      paymentToken: paymentToken,
      projectMetadataCid: projectMetadataCid,
      ids: ids,
      counts: counts,
      prices: prices,
      workIds: new string[](0),
      beneficiaryId: bytes32(0),
      deadline: deadline
    });

    (PremintingERC1155 t, MultiERC1155AssuranceContract ac) = _deployTokenAndAC(params);

    ValueThresholdCondition condition = _conditionFactory.createCondition(
      address(ac),
      threshold,
      deadline
    );

    _wireUpAndFinalize(t, ac, IAssuranceCondition(address(condition)), params);

    emit ProjectCreated(msg.sender, address(t), address(ac), workConditionOf[address(ac)]);

    return (t, ac);
  }

  /**
   * @notice Creates a project for a beneficiary id. The project keeps the proceeds;
   *         whoever is the registry's payout address at claim time may claim or
   *         refuse them, whether or not the identity was verified at creation.
   */
  function createERC1155AndAssuranceContractForBeneficiary(
    string memory metadataURI,
    string memory contractURI,
    address owner,
    bytes32 beneficiaryId,
    address paymentToken,
    uint256 threshold,
    uint256 deadline,
    string memory projectMetadataCid,
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices
  ) public returns (IERC1155, MultiERC1155AssuranceContract) {
    if (beneficiaryId == bytes32(0)) revert InvalidRecipientAddress();
    if (threshold == 0) revert InvalidThreshold();
    if (deadline <= block.timestamp) revert InvalidDeadline();

    address payout = beneficiaryRegistry.payoutAddress(beneficiaryId);
    if (beneficiaryRegistry.isBeneficiaryControlled(beneficiaryId) && msg.sender != payout) {
      revert OnlyPayoutAddressCanCreateForControlledBeneficiary();
    }
    CreateProjectParams memory params = CreateProjectParams({
      metadataURI: metadataURI,
      contractURI: contractURI,
      owner: owner,
      recipient: address(this),
      paymentToken: paymentToken,
      projectMetadataCid: projectMetadataCid,
      ids: ids,
      counts: counts,
      prices: prices,
      workIds: new string[](0),
      beneficiaryId: beneficiaryId,
      deadline: deadline
    });

    _validateProjectParams(params);
    PremintingERC1155 t = _deployToken(params);
    // Claim and refuse read the registry's current payout address (ADR 0015),
    // so a later rotation follows these funds even if the name is verified now.
    MultiERC1155AssuranceContract ac = _assuranceFactory.createBeneficiaryAssuranceContract(
      address(this), paymentToken, address(t), projectMetadataCid, beneficiaryId, address(beneficiaryRegistry), UNCLAIMED_PROCEEDS_WINDOW
    );
    ValueThresholdCondition condition = _conditionFactory.createCondition(address(ac), threshold, deadline);
    _wireUpAndFinalize(t, ac, IAssuranceCondition(address(condition)), params);
    emit ProjectCreated(msg.sender, address(t), address(ac), workConditionOf[address(ac)]);
    return (t, ac);
  }

  /// @notice Beneficiary-project variant of createERC1155AndAssuranceContractWithWorkItems.
  function createERC1155AndAssuranceContractForBeneficiaryWithWorkItems(
    string memory metadataURI,
    string memory contractURI,
    address owner,
    bytes32 beneficiaryId,
    address paymentToken,
    uint256 threshold,
    uint256 deadline,
    string memory projectMetadataCid,
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices,
    string[] memory workIds
  ) public returns (IERC1155, MultiERC1155AssuranceContract) {
    if (beneficiaryId == bytes32(0)) revert InvalidRecipientAddress();
    if (threshold == 0) revert InvalidThreshold();
    if (deadline <= block.timestamp) revert InvalidDeadline();
    address payout = beneficiaryRegistry.payoutAddress(beneficiaryId);
    if (beneficiaryRegistry.isBeneficiaryControlled(beneficiaryId) && msg.sender != payout) {
      revert OnlyPayoutAddressCanCreateForControlledBeneficiary();
    }
    CreateProjectParams memory params = CreateProjectParams({
      metadataURI: metadataURI,
      contractURI: contractURI,
      owner: owner,
      recipient: address(this),
      paymentToken: paymentToken,
      projectMetadataCid: projectMetadataCid,
      ids: ids,
      counts: counts,
      prices: prices,
      workIds: workIds,
      beneficiaryId: beneficiaryId,
      deadline: deadline
    });
    _validateProjectParams(params);
    PremintingERC1155 t = _deployToken(params);
    // Claim and refuse read the registry's current payout address (ADR 0015),
    // so a later rotation follows these funds even if the name is verified now.
    MultiERC1155AssuranceContract ac = _assuranceFactory.createBeneficiaryAssuranceContract(
      address(this), paymentToken, address(t), projectMetadataCid, beneficiaryId, address(beneficiaryRegistry), UNCLAIMED_PROCEEDS_WINDOW
    );
    ValueThresholdCondition condition = _conditionFactory.createCondition(address(ac), threshold, deadline);
    _wireUpAndFinalize(t, ac, IAssuranceCondition(address(condition)), params);
    emit ProjectCreated(msg.sender, address(t), address(ac), workConditionOf[address(ac)]);
    return (t, ac);
  }

  /**
   * @notice Creates a project with a custom IAssuranceCondition (for non-threshold conditions)
   * @dev The condition must already be deployed and reference the assurance contract if needed.
   */
  function createERC1155AndAssuranceContractWithCondition(
    string memory metadataURI,
    string memory contractURI,
    address owner,
    address recipient,
    address paymentToken,
    IAssuranceCondition condition,
    string memory projectMetadataCid,
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices
  ) public returns (IERC1155, MultiERC1155AssuranceContract) {
    CreateProjectParams memory params = CreateProjectParams({
      metadataURI: metadataURI,
      contractURI: contractURI,
      owner: owner,
      recipient: recipient,
      paymentToken: paymentToken,
      projectMetadataCid: projectMetadataCid,
      ids: ids,
      counts: counts,
      prices: prices,
      workIds: new string[](0),
      beneficiaryId: bytes32(0),
      deadline: 0
    });

    (PremintingERC1155 t, MultiERC1155AssuranceContract ac) = _deployTokenAndAC(params);

    _wireUpAndFinalize(t, ac, condition, params);

    emit ProjectCreated(msg.sender, address(t), address(ac), workConditionOf[address(ac)]);

    return (t, ac);
  }

  /// @notice Same project as createERC1155AndAssuranceContract, reserving these work ids.
  ///         An empty list still reserves one generated id, `project:0x` plus the project address.
  function createERC1155AndAssuranceContractWithWorkItems(
    string memory metadataURI,
    string memory contractURI,
    address owner,
    address recipient,
    address paymentToken,
    uint256 threshold,
    uint256 deadline,
    string memory projectMetadataCid,
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices,
    string[] memory workIds
  ) public returns (IERC1155, MultiERC1155AssuranceContract) {
    if (threshold == 0) revert InvalidThreshold();
    if (deadline <= block.timestamp) revert InvalidDeadline();
    CreateProjectParams memory params = CreateProjectParams({
      metadataURI: metadataURI,
      contractURI: contractURI,
      owner: owner,
      recipient: recipient,
      paymentToken: paymentToken,
      projectMetadataCid: projectMetadataCid,
      ids: ids,
      counts: counts,
      prices: prices,
      workIds: workIds,
      beneficiaryId: bytes32(0),
      deadline: deadline
    });
    (PremintingERC1155 t, MultiERC1155AssuranceContract ac) = _deployTokenAndAC(params);
    ValueThresholdCondition condition = _conditionFactory.createCondition(address(ac), threshold, deadline);
    _wireUpAndFinalize(t, ac, IAssuranceCondition(address(condition)), params);
    emit ProjectCreated(msg.sender, address(t), address(ac), workConditionOf[address(ac)]);
    return (t, ac);
  }

  /// @notice Create a ticket project. The transit address is the signing capability, not the payout.
  ///         Deployment uses the ordinary factory path. The claim code is built after this confirms.
  function createClaimTicketProject(
    string memory metadataURI,
    string memory contractURI,
    address owner,
    address transitAddress,
    address paymentToken,
    uint256 threshold,
    uint256 deadline,
    string memory projectMetadataCid,
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices,
    string[] memory workIds
  ) public returns (IERC1155, MultiERC1155AssuranceContract) {
    if (transitAddress == address(0)) revert InvalidTransitAddress();
    if (ticketProjectOf[transitAddress] != address(0)) revert DuplicateTransitAddress();
    if (threshold == 0) revert InvalidThreshold();
    if (deadline <= block.timestamp) revert InvalidDeadline();
    CreateProjectParams memory params = CreateProjectParams({
      metadataURI: metadataURI,
      contractURI: contractURI,
      owner: owner,
      recipient: transitAddress,
      paymentToken: paymentToken,
      projectMetadataCid: projectMetadataCid,
      ids: ids,
      counts: counts,
      prices: prices,
      workIds: workIds,
      beneficiaryId: bytes32(0),
      deadline: deadline
    });
    _validateProjectParams(params);
    // Deployment factories are immutable constructor arguments.
    // slither-disable-next-line reentrancy-no-eth
    PremintingERC1155 t = _deployToken(params);
    // slither-disable-next-line reentrancy-no-eth
    MultiERC1155AssuranceContract ac = claimTicketFactory.create(
      address(this), transitAddress, paymentToken, address(t), projectMetadataCid
    );
    ticketProjectOf[transitAddress] = address(ac);
    ValueThresholdCondition condition = _conditionFactory.createCondition(address(ac), threshold, deadline);
    _wireUpAndFinalize(t, ac, IAssuranceCondition(address(condition)), params, true);
    emit ClaimTicketProjectCreated(address(ac), transitAddress);
    emit ProjectCreated(msg.sender, address(t), address(ac), workConditionOf[address(ac)]);
    return (t, ac);
  }

  function workIdsOf(address project) external view returns (string[] memory) {
    return _projectWorkIds[project];
  }

  /// @notice Release this factory's work reservations after the project's condition has failed.
  function releaseWorkOnFailure(address project) external {
    string[] memory ids = _projectWorkIds[project];
    if (ids.length == 0) revert UnknownProjectWork(project);
    workRegistry.releaseBeneficiaryWorks(ids, project, workBeneficiaryOf[project]);
  }

  /// @notice Accept a proposal about your work; this starts its seven-day veto window.
  /// @notice Accept through the condition's authority. Ticket projects resolve that to the bound destination, or zero before redemption.
  function acceptWorkProject(address project) external {
    if (workConditionOf[project] == address(0)) revert UnknownProjectWork(project);
    WorkFundingCondition(workConditionOf[project]).accept(msg.sender);
  }

  /// @notice Veto a third-party proposal and atomically release its work reservations.
  function vetoWorkProject(address project) external {
    if (workConditionOf[project] == address(0)) revert UnknownProjectWork(project);
    WorkFundingCondition(workConditionOf[project]).veto(msg.sender);
    workRegistry.releaseBeneficiaryWorks(_projectWorkIds[project], project, workBeneficiaryOf[project]);
  }

  /// @notice Stable wallet identity for work occupancy; unrelated to contract ownership.
  function walletWorkBeneficiary(address wallet) public pure returns (bytes32) {
    return keccak256(abi.encode("wallet", wallet));
  }

  function _deployTokenAndAC(CreateProjectParams memory params)
    private
    returns (PremintingERC1155, MultiERC1155AssuranceContract)
  {
    _validateProjectParams(params);
    PremintingERC1155 t = _deployToken(params);

    MultiERC1155AssuranceContract ac = fixedControllerFactory.createDirect(
      address(this),
      params.recipient,
      params.paymentToken,
      address(t),
      params.projectMetadataCid
    );

    return (t, ac);
  }

  function _validateProjectParams(CreateProjectParams memory params) private view {
    if (params.owner == address(0)) revert InvalidOwnerAddress();
    if (params.recipient == address(0)) revert InvalidRecipientAddress();
    _requirePaymentToken(params.paymentToken);
    _validateTokenArrays(params.ids, params.counts, params.prices);
  }

  function _deployToken(CreateProjectParams memory params) private returns (PremintingERC1155) {
    return _premintingERC1155Factory.createPremintingERC1155(
      address(this), params.metadataURI, params.contractURI
    );
  }

  function _wireUpAndFinalize(
    PremintingERC1155 t,
    MultiERC1155AssuranceContract ac,
    IAssuranceCondition condition,
    CreateProjectParams memory params
  ) private {
    _wireUpAndFinalize(t, ac, condition, params, false);
  }

  function _wireUpAndFinalize(
    PremintingERC1155 t,
    MultiERC1155AssuranceContract ac,
    IAssuranceCondition condition,
    CreateProjectParams memory params,
    bool ticket
  ) private {
    address beneficiary = params.beneficiaryId == bytes32(0)
      ? params.recipient
      : beneficiaryRegistry.payoutAddress(params.beneficiaryId);
    bool thirdParty = ticket || msg.sender != beneficiary;
    // A caller who is not the recipient cannot reserve work titles without an end date,
    // and cannot push that end date past one year. The named person cannot reject the
    // project until a payout address exists, so the end date is what frees the titles.
    if (thirdParty && params.deadline == 0) revert ThirdPartyCustomConditionRequiresDeadline();
    if (thirdParty && params.deadline > block.timestamp + MAX_THIRD_PARTY_PROJECT_DURATION) {
      revert ThirdPartyDeadlineTooFar();
    }
    condition = creationFinalizer.deployWorkCondition(
      address(condition), address(beneficiaryRegistry), address(this), params.recipient,
      params.beneficiaryId, params.deadline, thirdParty,
      ticket ? address(ac) : address(0)
    );
    workConditionOf[address(ac)] = address(condition);
    if (ticket) {
      ClaimTicketAssuranceContract(address(ac)).bindRedemptionCondition(condition);
    }
    // Ticket projects pass the transit address as recipient. Keep that key after redeem.
    workBeneficiaryOf[address(ac)] = params.beneficiaryId == bytes32(0)
      ? walletWorkBeneficiary(params.recipient)
      : params.beneficiaryId;
    ac.setCondition(condition);
    ac.setPricesERC1155(params.ids, params.prices);
    ac.transferOwnership(params.owner);
    if (deployerGasTank != address(0)) {
      IDeployerGasTankEnrollment(deployerGasTank).enrollFor(msg.sender, address(ac));
    }

    t.mintBatch(address(ac), params.ids, params.counts);
    t.setReceiptTransferBridge(address(ac), true);
    PremintingERC1155Clone(address(t)).setReceiptOutcome(address(ac));
    t.renounceOwnership();
    _registerProjectWork(address(ac), params.workIds);
  }

  function _registerProjectWork(address project, string[] memory workIds) private {
    string[] memory ids = workIds;
    if (ids.length == 0) {
      ids = new string[](1);
      ids[0] = string.concat("project:", Strings.toHexString(uint160(project), 20));
    }
    // The assurance contract preserves recorded success if the underlying condition lapses.
    workRegistry.registerBeneficiaryWorks(ids, project, project, msg.sender, workBeneficiaryOf[project]);
    _projectWorkIds[project] = ids;
  }

  function _validateTokenArrays(
    uint256[] memory ids,
    uint256[] memory counts,
    uint256[] memory prices
  ) private pure {
    if (ids.length == 0) revert EmptyTokenList();
    if (ids.length != counts.length || ids.length != prices.length) revert TokenArrayLengthMismatch();
    for (uint256 i = 0; i < prices.length; i++) {
      if (prices[i] == 0) revert ZeroPrice();
    }
  }
}
