// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {IFundingMarket, IRefundableFundingMarket} from "./IFundingMarket.sol";

/// @notice The reimbursement side of an assurance market, as receipt notes use it.
interface IReimbursementMarket {
    function reimbursementEarnedBy(uint256 shares) external view returns (uint256);
    function withdrawReimbursementTo(address to, uint256 amount) external;
    function redeemPoolSharesTo(address to, uint256 shares) external returns (uint256);
}

/// @notice Storage-free market interactions for DelegatableNotes, run by delegatecall in
///         the notes' custody context. Split out only to keep DelegatableNotes under the
///         contract size limit. Every function returns the settlement tokens actually received.
contract ReceiptMarketCalls {
    address private immutable _self = address(this);
    error OnlyDelegateCall();
    error UnexpectedAmount();
    modifier onlyDelegateCall() { if (address(this) == _self) revert OnlyDelegateCall(); _; }

    function refundReceipt(address market, address receipt, uint256 id, uint256 count)
        external onlyDelegateCall returns (address token, uint256 received)
    {
        token = IFundingMarket(market).paymentToken();
        uint256 beforeBalance = IERC20(token).balanceOf(address(this));
        uint256[] memory ids = new uint256[](1); ids[0] = id;
        uint256[] memory counts = new uint256[](1); counts[0] = count;
        IERC1155(receipt).setApprovalForAll(market, true);
        IRefundableFundingMarket(market).refundERC1155(address(this), receipt, ids, counts, "");
        IERC1155(receipt).setApprovalForAll(market, false);
        received = IERC20(token).balanceOf(address(this)) - beforeBalance;
    }

    /// @dev Callers commit their accounting first and are nonReentrant, so the
    ///      balance delta is not an open reentrancy window.
    function withdrawReimbursement(address market, uint256 amount)
        external onlyDelegateCall returns (address token, uint256 received)
    {
        token = IFundingMarket(market).paymentToken();
        uint256 beforeBalance = IERC20(token).balanceOf(address(this));
        // slither-disable-next-line reentrancy-balance
        IReimbursementMarket(market).withdrawReimbursementTo(address(this), amount);
        received = IERC20(token).balanceOf(address(this)) - beforeBalance;
        if (received != amount) revert UnexpectedAmount();
    }

    function redeemPrincipal(address market, uint256 shares)
        external onlyDelegateCall returns (address token, uint256 received)
    {
        token = IFundingMarket(market).paymentToken();
        uint256 beforeBalance = IERC20(token).balanceOf(address(this));
        // The returned amount is not the source of truth; the balance delta is.
        // slither-disable-next-line reentrancy-balance,unused-return
        IReimbursementMarket(market).redeemPoolSharesTo(address(this), shares);
        received = IERC20(token).balanceOf(address(this)) - beforeBalance;
    }
}
