// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";

/// @notice Authorized-market stand-in for receipt settlement checks.
/// Price is 1 unit of paymentToken per receipt share.
contract ReceiptCustodyProbe is ERC1155Holder {
  address public paymentToken;
  address public otherToken;
  bool public pullOnRefund = true;
  bool public switchTokenOnWithdraw;
  uint256 public earned;

  function setPaymentToken(address token) external { paymentToken = token; }
  function setOtherToken(address token) external { otherToken = token; }
  function setPullOnRefund(bool pull) external { pullOnRefund = pull; }
  function setSwitchTokenOnWithdraw(bool switch_) external { switchTokenOnWithdraw = switch_; }
  function setEarned(uint256 earned_) external { earned = earned_; }

  function reimbursementEarnedBy(uint256) external view returns (uint256) { return earned; }

  function erc1155TotalCost(address, uint256[] calldata, uint256[] calldata counts) public pure returns (uint256) {
    uint256 total = 0;
    for (uint256 i = 0; i < counts.length; i++) total += counts[i];
    return total;
  }

  function buyERC1155(
    address buyer, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata data
  ) external {
    uint256 cost = erc1155TotalCost(token, ids, counts);
    require(IERC20(paymentToken).transferFrom(msg.sender, address(this), cost));
    IERC1155(token).safeBatchTransferFrom(address(this), buyer, ids, counts, data);
  }

  function refundERC1155(
    address holder, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata data
  ) external {
    if (pullOnRefund) IERC1155(token).safeBatchTransferFrom(holder, address(this), ids, counts, data);
    require(IERC20(paymentToken).transfer(holder, erc1155TotalCost(token, ids, counts)));
  }

  function redeemPoolSharesTo(address to, uint256 shares) external returns (uint256) {
    require(IERC20(paymentToken).transfer(to, shares));
    return shares;
  }

  function withdrawReimbursementTo(address to, uint256 amount) external {
    address token = switchTokenOnWithdraw ? otherToken : paymentToken;
    require(IERC20(token).transfer(to, amount));
  }
}
