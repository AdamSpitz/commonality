// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IEntryPoint} from "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AccountCallDecoder} from "./AccountCallDecoder.sol";
import {GasQuoteSettlement} from "./GasQuoteSettlement.sol";
import {GasTankEntryPointDeposits} from "./GasTankEntryPointDeposits.sol";
import {SponsoredAccounts} from "./SponsoredAccounts.sol";
import {IGasTankPaymasterFace} from "./IGasTankPaymasterFace.sol";

/**
 * @title StatementGasTank
 * @notice Per-sponsor ETH pot for signing enrolled statements. Not a paymaster.
 */
/// @dev Same conservation rule as DeployerGasTank: sponsor debits equal reserved face
///      deposits plus owner-withdrawable surplus. Surplus excludes totalTankBalance.
///      A second op cannot spend a balance already reserved at maxCost.
contract StatementGasTank is Ownable {
  uint8 private constant BELIEVES = 1;
  bytes4 private constant SET_BELIEF_SELECTOR = bytes4(keccak256("setBelief(bytes32,uint8)"));
  bytes4 private constant SET_BELIEFS_IN_BATCH_SELECTOR =
    bytes4(keccak256("setBeliefsInBatch(bytes32[],uint8[])"));

  struct SponsorshipConfig {
    uint192 maxSponsoredWeiPerWalletPerWindow;
    uint32 walletWindowSeconds;
  }

  struct WalletUsage {
    uint64 windowStartedAt;
    uint192 sponsoredWei;
  }

  mapping(address sponsor => uint256 balance) public tankBalance;
  uint256 public totalTankBalance;
  mapping(bytes32 codehash => bool allowed) public allowedAccountCodehash;
  mapping(bytes32 statementId => address sponsor) public sponsorOf;
  mapping(address sponsor => mapping(address wallet => WalletUsage usage)) public walletUsage;
  mapping(address face => bool isPaymaster) public isPaymaster;
  address[] public paymasterFaces;

  SponsorshipConfig public sponsorshipConfig;
  address public immutable beliefs;
  uint256 public faceDepositFloor;
  GasQuoteSettlement.Ledger private gasQuotes;

  event TankFunded(address indexed funder, address indexed sponsor, uint256 amount);
  event StatementEnrolled(address indexed sponsor, bytes32 indexed statementId);
  event SponsorshipConfigUpdated(uint192 maxSponsoredWeiPerWalletPerWindow, uint32 walletWindowSeconds);
  event TankDebited(address indexed sponsor, address indexed wallet, uint256 amount);
  event TankRefunded(address indexed sponsor, uint256 amount);
  event PaymasterFaceAdded(address indexed face, address indexed entryPoint);
  event FaceDepositFloorUpdated(uint256 floor);
  event AllowedAccountCodehashSet(bytes32 indexed codehash, bool allowed);
  event StatementReleased(address indexed sponsor, bytes32 indexed statementId);
  event SurplusWithdrawn(address indexed to, uint256 amount);

  error EmptyTankFunding();
  error InvalidSponsor();
  error InvalidBeliefs();
  error StatementAlreadyEnrolled(address sponsor);
  error NotStatementSponsor();
  error NoSurplus();
  error StatementNotEnrolled(bytes32 statementId);
  error StatementSponsorMismatch(bytes32 statementId, address sponsor);
  error AnchorStatementMissing(bytes32 statementId);
  error InsufficientTankBalance(uint256 balance, uint256 required);
  error WalletCapExceeded(uint256 alreadySponsored, uint256 requested, uint256 cap);
  error UnsupportedSponsoredCall(address target, bytes4 selector);
  error InvalidSponsoredCallDataLength(uint256 length);
  error SponsoredCallValueNotAllowed();
  error InvalidBatchLengths();
  error SponsoredBeliefMustBeSupport(uint8 beliefState);
  error EmptySponsoredBatch();
  error NotPaymasterFace();
  error PaymasterFaceAlreadyAdded();
  error InvalidPaymasterFace();

  constructor(
    address beliefs_,
    uint192 maxSponsoredWeiPerWalletPerWindow_,
    uint32 walletWindowSeconds_
  ) Ownable(msg.sender) {
    if (beliefs_ == address(0)) revert InvalidBeliefs();
    beliefs = beliefs_;
    _setSponsorshipConfig(maxSponsoredWeiPerWalletPerWindow_, walletWindowSeconds_);
    _setFaceDepositFloor(0.001 ether);
  }

  receive() external payable {}

  /// @notice Gift ETH to a sponsor's statement budget. Not a deposit and not withdrawable.
  ///         A later gift still credits this sponsor even if someone else has taken a statement
  ///         they previously enrolled. It does not restore that enrollment. There is no sponsor
  ///         withdrawal on purpose. `withdrawQuotedGasSurplus` returns only fee dust.
  function fundTank(address sponsor) external payable {
    if (sponsor == address(0)) revert InvalidSponsor();
    if (msg.value == 0) revert EmptyTankFunding();
    tankBalance[sponsor] += msg.value;
    totalTankBalance += msg.value;
    emit TankFunded(msg.sender, sponsor, msg.value);
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, faceDepositFloor);
  }

  function enroll(bytes32 statementId) external {
    _enroll(statementId);
  }

  /// @notice Same rules as `enroll`, one transaction. Chunk large sets; each id is a cold SSTORE.
  function enrollMany(bytes32[] calldata statementIds) external {
    for (uint256 i = 0; i < statementIds.length; i++) {
      _enroll(statementIds[i]);
    }
  }

  function release(bytes32 statementId) external {
    if (sponsorOf[statementId] != msg.sender) revert NotStatementSponsor();
    delete sponsorOf[statementId];
    emit StatementReleased(msg.sender, statementId);
  }

  function setAllowedAccountCodehash(bytes32 codehash, bool allowed) external onlyOwner {
    if (codehash == bytes32(0)) revert InvalidSponsor();
    allowedAccountCodehash[codehash] = allowed;
    emit AllowedAccountCodehashSet(codehash, allowed);
  }

  /// @notice Pay the tank owner fee dust only: ETH above every sponsor balance plus open quotes.
  ///         Sponsor balances (`tankBalance` / `totalTankBalance`) are gifts and must not be paid out here.
  function withdrawQuotedGasSurplus(address payable to) external onlyOwner {
    if (to == address(0)) revert InvalidSponsor();
    GasTankEntryPointDeposits.pullDownToFloor(paymasterFaces, 0);
    uint256 held = address(this).balance;
    uint256 reserved = totalTankBalance + gasQuotes.reserved;
    if (held <= reserved) revert NoSurplus();
    uint256 surplus = held - reserved;
    (bool ok,) = to.call{value: surplus}("");
    if (!ok) revert NoSurplus();
    emit SurplusWithdrawn(to, surplus);
    GasTankEntryPointDeposits.topUpToFloor(paymasterFaces, faceDepositFloor);
  }

  function _enroll(bytes32 statementId) private {
    if (statementId == bytes32(0)) revert StatementNotEnrolled(statementId);
    address existingSponsor = sponsorOf[statementId];
    if (existingSponsor == msg.sender) return;
    // Intended takeover rule, not a loss of funds. A zero balance means this statement is free
    // for a new sponsor. An in-flight quote is not zero: validation already subtracted it, and
    // the unused amount returns to this sponsor. ETH already credited to the old sponsor stays
    // theirs for other statements. A later fundTank does not put them back on this statement.
    if (
      existingSponsor != address(0)
        && (tankBalance[existingSponsor] != 0 || GasQuoteSettlement.hasOpenQuote(gasQuotes, existingSponsor))
    ) {
      revert StatementAlreadyEnrolled(existingSponsor);
    }
    sponsorOf[statementId] = msg.sender;
    emit StatementEnrolled(msg.sender, statementId);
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

  function validateStatementUserOp(
    bytes32 anchor,
    address sender,
    bytes calldata callData,
    uint256 maxCost
  ) external returns (bytes memory context) {
    if (!isPaymaster[msg.sender]) revert NotPaymasterFace();
    SponsoredAccounts.requireAllowed(allowedAccountCodehash, sender);
    address sponsor = sponsorOf[anchor];
    if (sponsor == address(0)) revert StatementNotEnrolled(anchor);
    if (tankBalance[sponsor] < maxCost) revert InsufficientTankBalance(tankBalance[sponsor], maxCost);

    _validateWalletCap(sponsor, sender, maxCost);
    _validateAccountCall(sponsor, anchor, callData);

    // Hold the guess until postOp reports the charge (EntryPoint cost plus buffer). The wallet cap keeps the guess.
    tankBalance[sponsor] -= maxCost;
    totalTankBalance -= maxCost;
    _recordWalletUsage(sponsor, sender, maxCost);
    emit TankDebited(sponsor, sender, maxCost);
    return GasQuoteSettlement.open(gasQuotes, sponsor, msg.sender, maxCost);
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

  function _setFaceDepositFloor(uint256 floor) private {
    faceDepositFloor = floor;
    emit FaceDepositFloorUpdated(floor);
  }

  function _validateWalletCap(address sponsor, address wallet, uint256 requested) private view {
    SponsorshipConfig memory config = sponsorshipConfig;
    if (config.maxSponsoredWeiPerWalletPerWindow == 0 || config.walletWindowSeconds == 0) return;

    WalletUsage memory usage = walletUsage[sponsor][wallet];
    uint256 alreadySponsored = block.timestamp >= usage.windowStartedAt + config.walletWindowSeconds
      ? 0
      : usage.sponsoredWei;
    if (alreadySponsored + requested > config.maxSponsoredWeiPerWalletPerWindow) {
      revert WalletCapExceeded(alreadySponsored, requested, config.maxSponsoredWeiPerWalletPerWindow);
    }
  }

  function _recordWalletUsage(address sponsor, address wallet, uint256 cost) private {
    SponsorshipConfig memory config = sponsorshipConfig;
    if (config.maxSponsoredWeiPerWalletPerWindow == 0 || config.walletWindowSeconds == 0) return;

    WalletUsage storage usage = walletUsage[sponsor][wallet];
    if (block.timestamp >= usage.windowStartedAt + config.walletWindowSeconds) {
      usage.windowStartedAt = uint64(block.timestamp);
      usage.sponsoredWei = uint192(cost);
    } else {
      usage.sponsoredWei += uint192(cost);
    }
  }

  function _validateAccountCall(address sponsor, bytes32 anchor, bytes calldata accountCallData) private view {
    AccountCallDecoder.Execution[] memory executions = AccountCallDecoder.decodeExecutions(accountCallData);
    if (executions.length == 0) revert EmptySponsoredBatch();
    bool sawAnchor = false;
    for (uint256 i = 0; i < executions.length; i++) {
      sawAnchor =
        _validateSponsoredCall(
          sponsor,
          anchor,
          executions[i].target,
          executions[i].value,
          executions[i].callData
        ) || sawAnchor;
    }
    if (!sawAnchor) revert AnchorStatementMissing(anchor);
  }

  function _validateSponsoredCall(
    address sponsor,
    bytes32 anchor,
    address target,
    uint256 value,
    bytes memory innerCallData
  ) private view returns (bool sawAnchor) {
    if (value != 0) revert SponsoredCallValueNotAllowed();
    if (innerCallData.length < 4) revert InvalidSponsoredCallDataLength(innerCallData.length);
    bytes4 selector = bytes4(innerCallData);
    if (target != beliefs) revert UnsupportedSponsoredCall(target, selector);

    if (selector == SET_BELIEF_SELECTOR) {
      (bytes32 statementId, uint8 beliefState) = abi.decode(_stripSelector(innerCallData), (bytes32, uint8));
      _requireSupport(sponsor, statementId, beliefState);
      return statementId == anchor;
    }

    if (selector == SET_BELIEFS_IN_BATCH_SELECTOR) {
      (bytes32[] memory statementIds, uint8[] memory beliefStates) = abi.decode(
        _stripSelector(innerCallData),
        (bytes32[], uint8[])
      );
      if (statementIds.length != beliefStates.length) revert InvalidBatchLengths();
      if (statementIds.length == 0) revert EmptySponsoredBatch();
      for (uint256 i = 0; i < statementIds.length; i++) {
        _requireSupport(sponsor, statementIds[i], beliefStates[i]);
        if (statementIds[i] == anchor) sawAnchor = true;
      }
      return sawAnchor;
    }

    revert UnsupportedSponsoredCall(target, selector);
  }

  function _requireSupport(address sponsor, bytes32 statementId, uint8 beliefState) private view {
    if (beliefState != BELIEVES) revert SponsoredBeliefMustBeSupport(beliefState);
    address statementSponsor = sponsorOf[statementId];
    if (statementSponsor == address(0)) revert StatementNotEnrolled(statementId);
    if (statementSponsor != sponsor) revert StatementSponsorMismatch(statementId, sponsor);
  }

  function _stripSelector(bytes memory callData) private pure returns (bytes memory args) {
    args = new bytes(callData.length - 4);
    for (uint256 i = 0; i < args.length; i++) {
      args[i] = callData[i + 4];
    }
  }
}
