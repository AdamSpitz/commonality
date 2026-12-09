// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {AccountCallDecoder} from "./AccountCallDecoder.sol";
import {GasQuoteSettlement} from "./GasQuoteSettlement.sol";
import {GasTankEntryPointDeposits} from "./GasTankEntryPointDeposits.sol";
import {SponsoredAccounts} from "./SponsoredAccounts.sol";
import {IGasTankPaymasterFace} from "./IGasTankPaymasterFace.sol";

interface IProjectOwner {
  function owner() external view returns (address);
}

interface IRefundableProject {
  function hasFailed() external view returns (bool);
}

interface IERC1155PrimaryMarketPricing {
  function paymentToken() external view returns (address);

  function erc1155TotalCost(
    address erc1155Addr,
    uint256[] calldata ids,
    uint256[] calldata counts
  ) external view returns (uint256);
}

/**
 * @title DeployerGasTank
 * @notice Per-deployer ETH pot and sponsorship policy. Not a paymaster.
 *         The deployer is the factory caller, not the project owner or recipient.
 *         EntryPoint v0.6 / v0.7 adapters call into this vault on even footing.
 *
 * Conservation: the sum of sponsor debits equals face deposits reserved for those quotes
 * plus owner-withdrawable surplus. Surplus is custody minus totalTankBalance and cannot
 * be drawn from totalTankBalance. Validation reserves maxCost or reverts, so a second
 * operation in the same bundle cannot spend a balance already reserved. postOp refunds
 * only the unused part of that quote after the fixed buffer in ADR 0032.
 */
contract DeployerGasTank is Ownable {
  bytes4 private constant ERC20_APPROVE_SELECTOR = IERC20.approve.selector;
  bytes4 private constant ERC1155_SET_APPROVAL_FOR_ALL_SELECTOR = IERC1155.setApprovalForAll.selector;
  bytes4 private constant BUY_ERC1155_SELECTOR =
    bytes4(keccak256("buyERC1155(address,address,uint256[],uint256[],bytes)"));
  bytes4 private constant REFUND_ERC1155_SELECTOR =
    bytes4(keccak256("refundERC1155(address,address,uint256[],uint256[],bytes)"));

  struct SponsorshipConfig {
    uint192 maxSponsoredWeiPerWalletPerWindow;
    uint32 walletWindowSeconds;
  }

  struct WalletUsage {
    uint64 windowStartedAt;
    uint192 sponsoredWei;
  }

  mapping(address deployer => uint256 balance) public tankBalance;
  uint256 public totalTankBalance;
  mapping(bytes32 codehash => bool allowed) public allowedAccountCodehash;
  mapping(address project => address deployer) public deployerOf;
  mapping(address factory => bool authorized) public isProjectFactory;
  mapping(address deployer => mapping(address wallet => WalletUsage usage)) public walletUsage;
  mapping(address face => bool isPaymaster) public isPaymaster;
  address[] public paymasterFaces;

  SponsorshipConfig public sponsorshipConfig;
  address public immutable settlementToken;
  uint256 public minSponsoredContributionAmount;
  uint256 public faceDepositFloor;
  GasQuoteSettlement.Ledger private gasQuotes;

  event TankFunded(address indexed funder, address indexed deployer, uint256 amount);
  event ProjectEnrolled(address indexed deployer, address indexed project);
  event ProjectFactoryAuthorizationSet(address indexed factory, bool authorized);
  event SponsorshipConfigUpdated(uint192 maxSponsoredWeiPerWalletPerWindow, uint32 walletWindowSeconds);
  event MinSponsoredContributionAmountUpdated(uint256 minSponsoredContributionAmount);
  event TankDebited(address indexed deployer, address indexed wallet, uint256 amount);
  event TankRefunded(address indexed deployer, uint256 amount);
  event PaymasterFaceAdded(address indexed face, address indexed entryPoint);
  event FaceDepositFloorUpdated(uint256 floor);
  event AllowedAccountCodehashSet(bytes32 indexed codehash, bool allowed);
  event SurplusWithdrawn(address indexed to, uint256 amount);

  error EmptyTankFunding();
  error InvalidProject();
  error ProjectAlreadyEnrolled(address deployer);
  error ProjectNotEnrolled(address project);
  error NotProjectFactory();
  error InvalidDeployer();
  error InsufficientTankBalance(uint256 balance, uint256 required);
  error WalletCapExceeded(uint256 alreadySponsored, uint256 requested, uint256 cap);
  error UnsupportedSponsoredCall(address target, bytes4 selector);
  error InvalidSponsoredCallDataLength(uint256 length);
  error SponsoredCallValueNotAllowed();
  error MissingSponsoredPrimaryAction();
  error SponsoredContributionBelowMinimum(uint256 contributionAmount, uint256 minimumAmount);
  error InsufficientSponsoredBuyBalance(uint256 balance, uint256 required);
  error InsufficientSponsoredBuyAllowance(uint256 allowance, uint256 required);
  error NotPaymasterFace();
  error PaymasterFaceAlreadyAdded();
  error InvalidPaymasterFace();
  error NoSurplus();

  constructor(
    address settlementToken_,
    uint192 maxSponsoredWeiPerWalletPerWindow_,
    uint32 walletWindowSeconds_,
    uint256 minSponsoredContributionAmount_
  ) Ownable(msg.sender) {
    if (settlementToken_ == address(0)) revert InvalidProject();
    settlementToken = settlementToken_;
    _setSponsorshipConfig(maxSponsoredWeiPerWalletPerWindow_, walletWindowSeconds_);
    _setMinSponsoredContributionAmount(minSponsoredContributionAmount_);
    _setFaceDepositFloor(0.001 ether);
  }

  receive() external payable {}

  /// @notice Gift ETH to a deployer's sponsorship budget. Not a deposit and not withdrawable.
  ///         Unused balance stays available for that deployer's later projects. There is no
  ///         sponsor withdrawal on purpose: a withdrawal path would let sponsorship be used as
  ///         a pass-through. `withdrawQuotedGasSurplus` is unrelated; it returns only fee dust.
  function fundTank(address deployer) external payable {
    if (deployer == address(0)) revert InvalidProject();
    if (msg.value == 0) revert EmptyTankFunding();
    tankBalance[deployer] += msg.value;
    totalTankBalance += msg.value;
    emit TankFunded(msg.sender, deployer, msg.value);
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, faceDepositFloor);
  }

  /// @notice First caller binds the project to their own tank. The project owner may replace that binding with themselves.
  function enroll(address project) external {
    if (project == address(0)) revert InvalidProject();
    address existingDeployer = deployerOf[project];
    if (existingDeployer == address(0)) {
      deployerOf[project] = msg.sender;
      emit ProjectEnrolled(msg.sender, project);
      return;
    }
    if (project.code.length == 0 || msg.sender != IProjectOwner(project).owner()) {
      revert ProjectAlreadyEnrolled(existingDeployer);
    }
    if (msg.sender == existingDeployer) return;
    deployerOf[project] = msg.sender;
    emit ProjectEnrolled(msg.sender, project);
  }

  function setProjectFactory(address factory, bool authorized) external onlyOwner {
    if (factory == address(0)) revert InvalidProject();
    isProjectFactory[factory] = authorized;
    emit ProjectFactoryAuthorizationSet(factory, authorized);
  }

  /// @notice Creation-time enrollment. Overwrites a predicted-address squat.
  ///         The factory must pass its own caller. That account need not own the project.
  function enrollFor(address deployer, address project) external {
    if (!isProjectFactory[msg.sender]) revert NotProjectFactory();
    if (deployer == address(0) || project == address(0)) revert InvalidDeployer();
    deployerOf[project] = deployer;
    emit ProjectEnrolled(deployer, project);
  }

  function addPaymasterFace(address face) external onlyOwner {
    if (face == address(0)) revert InvalidPaymasterFace();
    if (IGasTankPaymasterFace(face).vault() != address(this)) revert InvalidPaymasterFace();
    if (isPaymaster[face]) revert PaymasterFaceAlreadyAdded();
    IEntryPoint ep = IGasTankPaymasterFace(face).entryPoint();
    if (address(ep) == address(0)) revert InvalidPaymasterFace();
    isPaymaster[face] = true;
    paymasterFaces.push(face);
    emit PaymasterFaceAdded(face, address(ep));
    GasTankEntryPointDeposits.topUp(face, faceDepositFloor);
  }

  function setSponsorshipConfig(
    uint192 maxSponsoredWeiPerWalletPerWindow,
    uint32 walletWindowSeconds
  ) external onlyOwner {
    _setSponsorshipConfig(maxSponsoredWeiPerWalletPerWindow, walletWindowSeconds);
  }

  function setMinSponsoredContributionAmount(uint256 minSponsoredContributionAmount_) external onlyOwner {
    _setMinSponsoredContributionAmount(minSponsoredContributionAmount_);
  }

  function setFaceDepositFloor(uint256 floor) external onlyOwner {
    _setFaceDepositFloor(floor);
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, floor);
  }

  function replenishFaceDeposits() external {
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, faceDepositFloor);
  }

  function rebalanceFaceDeposits() external onlyOwner {
    GasTankEntryPointDeposits.pullDownToFloor(paymasterFaces, 0);
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, faceDepositFloor);
  }

  function topUpFace(address face, uint256 target) external onlyOwner {
    if (!isPaymaster[face]) revert NotPaymasterFace();
    GasTankEntryPointDeposits.topUp(face, target);
  }

  function setAllowedAccountCodehash(bytes32 codehash, bool allowed) external onlyOwner {
    if (codehash == bytes32(0)) revert InvalidProject();
    allowedAccountCodehash[codehash] = allowed;
    emit AllowedAccountCodehashSet(codehash, allowed);
  }

  /// @notice Pay the tank owner fee dust only: ETH above every sponsor balance plus open quotes.
  ///         Sponsor balances (`tankBalance` / `totalTankBalance`) are gifts and must not be paid out here.
  function withdrawQuotedGasSurplus(address payable to) external onlyOwner {
    if (to == address(0)) revert InvalidProject();
    GasTankEntryPointDeposits.pullDownToFloor(paymasterFaces, 0);
    uint256 custody = address(this).balance;
    uint256 reserved = totalTankBalance + gasQuotes.reserved;
    if (custody <= reserved) revert NoSurplus();
    uint256 surplus = custody - reserved;
    (bool ok,) = to.call{value: surplus}("");
    if (!ok) revert NoSurplus();
    emit SurplusWithdrawn(to, surplus);
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, faceDepositFloor);
  }

  function validateDeployerUserOp(
    address project,
    address sender,
    bytes calldata callData,
    uint256 maxCost
  ) external returns (bytes memory context) {
    if (!isPaymaster[msg.sender]) revert NotPaymasterFace();
    SponsoredAccounts.requireAllowed(allowedAccountCodehash, sender);
    address deployer = deployerOf[project];
    if (deployer == address(0)) revert ProjectNotEnrolled(project);
    if (tankBalance[deployer] < maxCost) revert InsufficientTankBalance(tankBalance[deployer], maxCost);

    _validateWalletCap(deployer, sender, maxCost);
    _validateAccountCall(project, sender, callData);
    // Hold the guess until postOp reports the charge (EntryPoint cost plus buffer). The wallet cap keeps the guess.
    tankBalance[deployer] -= maxCost;
    totalTankBalance -= maxCost;
    _recordWalletUsage(deployer, sender, maxCost);
    emit TankDebited(deployer, sender, maxCost);
    return GasQuoteSettlement.open(gasQuotes, deployer, msg.sender, maxCost);
  }

  /// @notice Called by a paymaster face after the sponsored action. Credits this quote only.
  function noteSponsoredGas(bytes calldata context, uint256 chargedCost) external {
    if (!isPaymaster[msg.sender]) revert NotPaymasterFace();
    (address sponsor, uint256 refund, bool settled) = GasQuoteSettlement.notePostOp(gasQuotes, msg.sender, context, chargedCost);
    if (settled) _refundSponsor(sponsor, refund);
  }

  function _refundSponsor(address sponsor, uint256 refund) private {
    if (refund == 0) return;
    tankBalance[sponsor] += refund;
    totalTankBalance += refund;
    emit TankRefunded(sponsor, refund);
  }


  function _setSponsorshipConfig(
    uint192 maxSponsoredWeiPerWalletPerWindow,
    uint32 walletWindowSeconds
  ) private {
    sponsorshipConfig = SponsorshipConfig({
      maxSponsoredWeiPerWalletPerWindow: maxSponsoredWeiPerWalletPerWindow,
      walletWindowSeconds: walletWindowSeconds
    });
    emit SponsorshipConfigUpdated(maxSponsoredWeiPerWalletPerWindow, walletWindowSeconds);
  }

  function _setMinSponsoredContributionAmount(uint256 minSponsoredContributionAmount_) private {
    minSponsoredContributionAmount = minSponsoredContributionAmount_;
    emit MinSponsoredContributionAmountUpdated(minSponsoredContributionAmount_);
  }

  function _setFaceDepositFloor(uint256 floor) private {
    faceDepositFloor = floor;
    emit FaceDepositFloorUpdated(floor);
  }

  function _validateWalletCap(address deployer, address wallet, uint256 requested) private view {
    SponsorshipConfig memory config = sponsorshipConfig;
    if (config.maxSponsoredWeiPerWalletPerWindow == 0 || config.walletWindowSeconds == 0) return;

    WalletUsage memory usage = walletUsage[deployer][wallet];
    uint256 alreadySponsored = block.timestamp >= usage.windowStartedAt + config.walletWindowSeconds
      ? 0
      : usage.sponsoredWei;
    if (alreadySponsored + requested > config.maxSponsoredWeiPerWalletPerWindow) {
      revert WalletCapExceeded(alreadySponsored, requested, config.maxSponsoredWeiPerWalletPerWindow);
    }
  }

  function _recordWalletUsage(address deployer, address wallet, uint256 cost) private {
    SponsorshipConfig memory config = sponsorshipConfig;
    if (config.maxSponsoredWeiPerWalletPerWindow == 0 || config.walletWindowSeconds == 0) return;

    WalletUsage storage usage = walletUsage[deployer][wallet];
    if (block.timestamp >= usage.windowStartedAt + config.walletWindowSeconds) {
      usage.windowStartedAt = uint64(block.timestamp);
      usage.sponsoredWei = uint192(cost);
    } else {
      usage.sponsoredWei += uint192(cost);
    }
  }

  function _validateAccountCall(address project, address sender, bytes calldata accountCallData) private view {
    AccountCallDecoder.Execution[] memory executions = AccountCallDecoder.decodeExecutions(accountCallData);
    bool hasPrimaryAction = false;
    address receiptToken = address(0);
    address approvedReceiptToken = address(0);
    for (uint256 i = 0; i < executions.length; i++) {
      (bool primary, address token) = _validateSponsoredCall(
        project,
        sender,
        approvedReceiptToken,
        executions[i].target,
        executions[i].value,
        executions[i].callData
      );
      if (bytes4(executions[i].callData) == ERC1155_SET_APPROVAL_FOR_ALL_SELECTOR) {
        approvedReceiptToken = executions[i].target;
      }
      hasPrimaryAction = primary || hasPrimaryAction;
      if (token != address(0)) {
        if (receiptToken != address(0) && receiptToken != token) revert UnsupportedSponsoredCall(token, bytes4(0));
        receiptToken = token;
      }
    }
    if (!hasPrimaryAction) revert MissingSponsoredPrimaryAction();
    for (uint256 i = 0; i < executions.length; i++) {
      bytes memory inner = executions[i].callData;
      if (inner.length < 4 || bytes4(inner) != ERC1155_SET_APPROVAL_FOR_ALL_SELECTOR) continue;
      if (executions[i].target != receiptToken) revert UnsupportedSponsoredCall(executions[i].target, ERC1155_SET_APPROVAL_FOR_ALL_SELECTOR);
    }
    _validateBuyPayments(project, sender, executions);
  }

  function _validateSponsoredCall(
    address project,
    address sender,
    address approvedReceiptToken,
    address target,
    uint256 value,
    bytes memory innerCallData
  ) private view returns (bool hasPrimaryAction, address receiptToken) {
    if (value != 0) revert SponsoredCallValueNotAllowed();
    if (innerCallData.length < 4) revert InvalidSponsoredCallDataLength(innerCallData.length);
    bytes4 selector = bytes4(innerCallData);

    if (target == project && selector == BUY_ERC1155_SELECTOR) {
      (, address token,,,) = abi.decode(_stripSelector(innerCallData), (address, address, uint256[], uint256[], bytes));
      return (true, token);
    }

    if (target == project && selector == REFUND_ERC1155_SELECTOR) {
      return (true, _validateRefund(project, sender, approvedReceiptToken, innerCallData));
    }

    if (selector == ERC20_APPROVE_SELECTOR && target == settlementToken) {
      (address spender,) = abi.decode(_stripSelector(innerCallData), (address, uint256));
      if (spender == project) return (false, address(0));
    }

    if (selector == ERC1155_SET_APPROVAL_FOR_ALL_SELECTOR) {
      (address operator, bool approved) = abi.decode(_stripSelector(innerCallData), (address, bool));
      if (operator == project && approved) return (false, address(0));
    }

    revert UnsupportedSponsoredCall(target, selector);
  }

  function _validateBuyPayments(
    address project,
    address sender,
    AccountCallDecoder.Execution[] memory executions
  ) private view {
    // Written before they are read. Named so a later buy in the same batch can reuse them.
    IERC20 paymentToken = IERC20(address(0));
    uint256 balance = 0;
    uint256 allowance = 0;
    uint256 approvedAmount = 0;
    bool hasBatchApproval = false;

    for (uint256 i = 0; i < executions.length; i++) {
      bytes memory callData = executions[i].callData;
      bytes4 selector = bytes4(callData);
      if (selector == ERC20_APPROVE_SELECTOR) {
        // Token and spender are not rechecked here on purpose. _validateSponsoredCall has
        // already rejected any approve that is not settlementToken approving `project`.
        (, approvedAmount) = abi.decode(_stripSelector(callData), (address, uint256));
        hasBatchApproval = true;
        if (address(paymentToken) == settlementToken) allowance = approvedAmount;
      }
      if (selector != BUY_ERC1155_SELECTOR) continue;

      uint256 cost = _sponsoredBuyCost(project, callData);
      if (address(paymentToken) == address(0)) {
        paymentToken = IERC20(IERC1155PrimaryMarketPricing(project).paymentToken());
        balance = paymentToken.balanceOf(sender);
        allowance = hasBatchApproval && address(paymentToken) == settlementToken
          ? approvedAmount
          : paymentToken.allowance(sender, project);
      }
      if (balance < cost) revert InsufficientSponsoredBuyBalance(balance, cost);
      if (allowance < cost) revert InsufficientSponsoredBuyAllowance(allowance, cost);
      balance -= cost;
      allowance -= cost;
    }
  }

  function _sponsoredBuyCost(address project, bytes memory buyCallData) private view returns (uint256 contributionAmount) {
    (, address erc1155Addr, uint256[] memory ids, uint256[] memory counts,) = abi.decode(
      _stripSelector(buyCallData),
      (address, address, uint256[], uint256[], bytes)
    );
    contributionAmount = IERC1155PrimaryMarketPricing(project).erc1155TotalCost(
      erc1155Addr,
      ids,
      counts
    );
    uint256 minimumAmount = minSponsoredContributionAmount;
    if (contributionAmount < minimumAmount) {
      revert SponsoredContributionBelowMinimum(contributionAmount, minimumAmount);
    }
  }

  function _validateRefund(address project, address sender, address approvedReceiptToken, bytes memory callData)
    private view returns (address token)
  {
    if (!IRefundableProject(project).hasFailed()) revert UnsupportedSponsoredCall(project, REFUND_ERC1155_SELECTOR);
    address holder;
    uint256[] memory ids;
    uint256[] memory counts;
    (holder, token, ids, counts,) = abi.decode(
      _stripSelector(callData), (address, address, uint256[], uint256[], bytes)
    );
    if (holder != sender || ids.length == 0 || ids.length != counts.length
      || IERC1155PrimaryMarketPricing(project).erc1155TotalCost(token, ids, counts) == 0) {
      revert UnsupportedSponsoredCall(project, REFUND_ERC1155_SELECTOR);
    }
    if (token != approvedReceiptToken && !IERC1155(token).isApprovedForAll(sender, project)) {
      revert UnsupportedSponsoredCall(project, REFUND_ERC1155_SELECTOR);
    }
    for (uint256 i = 0; i < ids.length; i++) {
      if (counts[i] == 0 || IERC1155(token).balanceOf(holder, ids[i]) < counts[i]) {
        revert UnsupportedSponsoredCall(project, REFUND_ERC1155_SELECTOR);
      }
      for (uint256 j = 0; j < i; j++) {
        if (ids[i] == ids[j]) revert UnsupportedSponsoredCall(project, REFUND_ERC1155_SELECTOR);
      }
    }
  }

  function _stripSelector(bytes memory callData) private pure returns (bytes memory args) {
    args = new bytes(callData.length - 4);
    for (uint256 i = 0; i < args.length; i++) {
      args[i] = callData[i + 4];
    }
  }
}
