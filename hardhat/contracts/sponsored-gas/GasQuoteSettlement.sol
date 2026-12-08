// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @notice Remembers a sponsorship guess and returns what the EntryPoint did not charge.
///         The guess is charged first so two actions cannot spend the same funds. The unused
///         part is credited from the cost the EntryPoint reports for that quote, not from a
///         later deposit balance. A deposit change can belong to another funder or to a top-up.
library GasQuoteSettlement {
  struct Quote {
    address sponsor;
    uint256 quoted;
    address face;
    bool exists;
  }

  struct Ledger {
    uint256 nextId;
    mapping(uint256 id => Quote quote) quotes;
    mapping(address face => uint256 openCount) openCount;
  }

  error QuoteUnknown();

  event GasQuoteOpened(uint256 indexed quoteId, address indexed sponsor, address indexed face, uint256 quoted);
  event GasQuoteSettled(uint256 indexed quoteId, address indexed sponsor, uint256 quoted, uint256 refund);

  function open(Ledger storage ledger, address sponsor, address face, uint256 quoted) internal returns (bytes memory context) {
    uint256 id = ++ledger.nextId;
    ledger.quotes[id] = Quote({sponsor: sponsor, quoted: quoted, face: face, exists: true});
    ledger.openCount[face] += 1;
    emit GasQuoteOpened(id, sponsor, face, quoted);
    return abi.encode(id);
  }

  /// @dev Called from the paymaster after the action. `actualGasCost` is the cost the EntryPoint
  ///      reported for this quote. It does not include the gas this callback then consumes; that
  ///      overhead stays on the face deposit and is the operator's cost, not another funder's.
  function notePostOp(Ledger storage ledger, address face, bytes calldata context, uint256 actualGasCost)
    internal
    returns (address sponsor, uint256 refund, bool settled)
  {
    if (context.length == 0) return (address(0), 0, false);
    uint256 id = abi.decode(context, (uint256));
    Quote storage quote = ledger.quotes[id];
    if (!quote.exists || quote.face != face) revert QuoteUnknown();
    if (ledger.openCount[face] == 0) revert QuoteUnknown();
    ledger.openCount[face] -= 1;
    sponsor = quote.sponsor;
    refund = actualGasCost >= quote.quoted ? 0 : quote.quoted - actualGasCost;
    emit GasQuoteSettled(id, sponsor, quote.quoted, refund);
    delete ledger.quotes[id];
    settled = true;
  }

  function hasUnsettled(Ledger storage ledger, address face) internal view returns (bool) {
    return ledger.openCount[face] != 0;
  }
}
