// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IReimbursementPools, IAssuranceReimbursement, AssuranceReimbursement} from "./AssuranceReimbursement.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {IFundingMarket, IRefundableFundingMarket} from "./IFundingMarket.sol";

/// @notice Private accounting companion of one DelegatableNotes deployment. Holds no funds.
contract PoolNoteAccounting {
    address private immutable _notes = msg.sender;
    uint256 private constant SCALE = 1e76;
    struct Position { uint256 checkpoint; uint256 remainder; uint256 credit; bool redeemed; }
    mapping(uint256 => Position) public positions;
    error OnlyNotes();
    error AlreadyRedeemed();
    modifier onlyNotes() { if (msg.sender != _notes) revert OnlyNotes(); _; }
    modifier onlyDelegate() { if (address(this) != _notes) revert OnlyNotes(); _; }

    /// @dev Immutable, storage-free interaction code executed in the notes' custody context.
    function refundReceipt(address market, address receipt, uint256 id, uint256 count)
        external onlyDelegate returns (address token, uint256 amount)
    {
        token = IFundingMarket(market).paymentToken();
        uint256 beforeBalance = IERC20(token).balanceOf(address(this));
        uint256[] memory ids = new uint256[](1); ids[0] = id;
        uint256[] memory counts = new uint256[](1); counts[0] = count;
        IERC1155(receipt).setApprovalForAll(market, true);
        IRefundableFundingMarket(market).refundERC1155(address(this), receipt, ids, counts, "");
        IERC1155(receipt).setApprovalForAll(market, false);
        amount = IERC20(token).balanceOf(address(this)) - beforeBalance;
    }
    function receivePayment(address market, uint256 shares, uint256 amount, bool principal)
        external onlyDelegate returns (address token, uint256 received)
    {
        token = IFundingMarket(market).paymentToken();
        uint256 beforeBalance = IERC20(token).balanceOf(address(this));
        // Measure tokens actually received. prepare() commits the accounting
        // before this delegatecall, and the only callers are nonReentrant, so
        // the balance delta is not an open reentrancy window.
        // The returned amount is not the source of truth; the balance delta below is.
        // slither-disable-next-line reentrancy-balance,unused-return
        if (principal) IReimbursementPools(market).redeemPoolSharesTo(address(this), shares);
        // slither-disable-next-line reentrancy-balance
        else IAssuranceReimbursement(market).withdrawReimbursementTo(address(this), amount);
        received = IERC20(token).balanceOf(address(this)) - beforeBalance;
        if (!principal && received != amount) revert OnlyNotes();
    }

    function _settle(uint256 id, address market, uint256 shares) private {
        Position storage p = positions[id];
        if (p.redeemed) return;
        uint256 product = IReimbursementPools(market).P(0);
        // Store P+1: zero then means an untouched note, while P=0 remains a
        // valid full-buyout checkpoint. All note shares were bought at P=SCALE.
        uint256 delta = (p.checkpoint == 0 ? SCALE : p.checkpoint - 1) - product;
        uint256 carry = p.remainder + mulmod(shares, delta, SCALE);
        p.credit += Math.mulDiv(shares, delta, SCALE) + carry / SCALE;
        p.remainder = carry % SCALE;
        p.checkpoint = product + 1;
    }
    function split(uint256 from, uint256 to, address market, uint256 shares, uint256 amount, uint256 total) external onlyNotes {
        if (!AssuranceReimbursement.isPool(market)) return;
        _settle(from, market, shares);
        Position storage source = positions[from];
        // Split unwithdrawn assets, not historical withdrawal debt. Keep every
        // division residual on the source so splitting cannot manufacture cash.
        uint256 credit = Math.mulDiv(source.credit, amount, total);
        uint256 remainder = Math.mulDiv(source.remainder, amount, total);
        positions[to] = Position(source.checkpoint, remainder, credit, source.redeemed);
        source.credit -= credit; source.remainder -= remainder;
    }
    function prepare(uint256 id, address market, uint256 shares, uint256 withdrawn, bool principal) external onlyNotes returns (uint256 amount) {
        if (principal) {
            if (!AssuranceReimbursement.isPool(market) || positions[id].redeemed) revert AlreadyRedeemed();
            _settle(id, market, shares);
            positions[id].redeemed = true;
            return 0;
        }
        if (!AssuranceReimbursement.isPool(market)) {
            uint256 earned = AssuranceReimbursement.earnedLegacy(market, shares);
            return earned > withdrawn ? earned - withdrawn : 0;
        }
        _settle(id, market, shares);
        amount = positions[id].credit;
        positions[id].credit = 0;
    }
}
