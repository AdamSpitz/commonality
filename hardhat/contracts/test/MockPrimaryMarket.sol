// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockPrimaryMarket {
  address public paymentToken;
  uint256 public price = 1;
  bytes32 public beneficiaryId;
  address public recipient;
  address public proceedsRegistry;
  bool public hasFailed;

  function setFailed(bool failed) external { hasFailed = failed; }

  function setPaymentToken(address token) external { paymentToken = token; }

  function buyERC1155(address, address token, uint256[] calldata ids, uint256[] calldata counts, bytes calldata) external {
    require(IERC20(paymentToken).transferFrom(msg.sender, address(this), erc1155TotalCost(token, ids, counts)));
  }

  function setRoute(bytes32 beneficiaryId_, address recipient_, address registry_) external {
    beneficiaryId = beneficiaryId_;
    recipient = recipient_;
    proceedsRegistry = registry_;
  }

  function setPrice(uint256 price_) external {
    price = price_;
  }

  function erc1155TotalCost(
    address,
    uint256[] calldata,
    uint256[] calldata counts
  ) public view returns (uint256) {
    uint256 totalCount = 0;
    for (uint256 i = 0; i < counts.length; i++) {
      totalCount += counts[i];
    }
    return price * totalCount;
  }
}
