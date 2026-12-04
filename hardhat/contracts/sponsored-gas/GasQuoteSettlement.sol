// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import {IGasTankPaymasterFace} from "./IGasTankPaymasterFace.sol";

/// @notice Remembers a sponsorship guess and later measures what the network did not take.
///         The guess is charged first so two actions cannot spend the same funds. The unused
///         part is not the tank owner's money. It goes back to the funder once it is visible.
library GasQuoteSettlement {
  struct Quote {
    address sponsor;
    uint256 quoted;
    address face;
    uint256 depositAtPostOp;
    bool exists;
  }

  struct Face {
    uint256 openCount;
    uint256 awaitingId;
    uint256 pendingId;
    uint256 pendingDeposit;
  }

  struct Ledger {
    uint256 nextId;
    mapping(uint256 id => Quote quote) quotes;
    mapping(address face => Face state) faces;
  }

  error QuoteUnknown();
  error QuoteStillOpen();
  error RefundUnmeasurable();

  event GasQuoteOpened(uint256 indexed quoteId, address indexed sponsor, address indexed face, uint256 quoted);
  event GasQuoteSettled(uint256 indexed quoteId, address indexed sponsor, uint256 quoted, uint256 refund);

  function open(Ledger storage ledger, address sponsor, address face, uint256 quoted) internal returns (bytes memory context) {
    uint256 id = ++ledger.nextId;
    ledger.quotes[id] = Quote({
      sponsor: sponsor,
      quoted: quoted,
      face: face,
      depositAtPostOp: 0,
      exists: true
    });
    ledger.faces[face].openCount += 1;
    emit GasQuoteOpened(id, sponsor, face, quoted);
    return abi.encode(id);
  }

  /// @dev Called from the paymaster after the action, before the network returns the unused fee.
  ///      A later action's note, or `settleAwaiting`, sees that return and credits the earlier funder.
  function notePostOp(Ledger storage ledger, address face, bytes calldata context)
    internal
    returns (address sponsor, uint256 refund, bool settled)
  {
    if (context.length == 0) return (address(0), 0, false);
    uint256 id = abi.decode(context, (uint256));
    Quote storage quote = ledger.quotes[id];
    if (!quote.exists || quote.face != face) revert QuoteUnknown();
    Face storage state = ledger.faces[face];
    if (state.openCount == 0) revert QuoteUnknown();
    state.openCount -= 1;

    uint256 depositNow = IGasTankPaymasterFace(face).entryPoint().balanceOf(face);
    if (state.pendingId != 0) {
      (sponsor, refund) = _take(ledger, state.pendingId, depositNow - state.pendingDeposit);
      settled = true;
      state.pendingId = 0;
      state.pendingDeposit = 0;
    }
    if (state.openCount == 0) {
      state.awaitingId = id;
      quote.depositAtPostOp = depositNow;
    } else {
      state.pendingId = id;
      state.pendingDeposit = depositNow;
    }
  }

  /// @dev Credits the last action on this face, once the network has returned its unused fee.
  function settleAwaiting(Ledger storage ledger, address face)
    internal
    returns (address sponsor, uint256 refund, bool settled)
  {
    Face storage state = ledger.faces[face];
    if (state.openCount != 0 || state.pendingId != 0) revert QuoteStillOpen();
    uint256 id = state.awaitingId;
    if (id == 0) return (address(0), 0, false);
    Quote storage quote = ledger.quotes[id];
    uint256 depositNow = IGasTankPaymasterFace(face).entryPoint().balanceOf(face);
    if (depositNow < quote.depositAtPostOp) revert RefundUnmeasurable();
    uint256 measured = depositNow - quote.depositAtPostOp;
    (sponsor, refund) = _take(ledger, id, measured);
    state.awaitingId = 0;
    settled = true;
  }

  function hasUnsettled(Ledger storage ledger, address face) internal view returns (bool) {
    Face storage state = ledger.faces[face];
    return state.openCount != 0 || state.pendingId != 0 || state.awaitingId != 0;
  }

  function _take(Ledger storage ledger, uint256 id, uint256 refund)
    private
    returns (address sponsor, uint256 amount)
  {
    Quote storage quote = ledger.quotes[id];
    if (refund > quote.quoted) revert RefundUnmeasurable();
    sponsor = quote.sponsor;
    amount = refund;
    emit GasQuoteSettled(id, sponsor, quote.quoted, refund);
    delete ledger.quotes[id];
  }
}
