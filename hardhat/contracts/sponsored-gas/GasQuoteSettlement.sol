// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/// @notice Remembers a sponsorship guess and returns what the EntryPoint did not charge.
///         The guess is charged first so two actions cannot spend the same funds. The unused
///         part is credited from the cost the EntryPoint reports for that quote plus a buffer,
///         not from a later deposit balance. A deposit change can belong to another funder or a top-up.
library GasQuoteSettlement {
  struct Quote {
    address sponsor;
    uint256 quoted;
    address face;
    bool exists;
  }

  struct Ledger {
    uint256 nextId;
    // Keep open quotes reserved even if the EntryPoint finishes without settling them.
    uint256 reserved;
    mapping(uint256 id => Quote quote) quotes;
    mapping(address sponsor => uint256 count) openBySponsor;
  }

  error QuoteUnknown();

  event GasQuoteOpened(uint256 indexed quoteId, address indexed sponsor, address indexed face, uint256 quoted);
  event GasQuoteSettled(uint256 indexed quoteId, address indexed sponsor, uint256 quoted, uint256 refund);

  function open(Ledger storage ledger, address sponsor, address face, uint256 quoted) internal returns (bytes memory context) {
    uint256 id = ++ledger.nextId;
    ledger.reserved += quoted;
    ledger.quotes[id] = Quote({sponsor: sponsor, quoted: quoted, face: face, exists: true});
    ledger.openBySponsor[sponsor] += 1;
    emit GasQuoteOpened(id, sponsor, face, quoted);
    return abi.encode(id);
  }

  /// @dev Called from the paymaster after the action. `chargedCost` is the EntryPoint's reported
  ///      cost plus the face's ceiling on what the EntryPoint adds afterwards, so it is never below
  ///      the final charge. Invariant: the sponsor pays at least the final charge, so other
  ///      sponsors' balances stay backed. See specs/decisions/0032-sponsored-gas-postop-buffer.md.
  function notePostOp(Ledger storage ledger, address face, bytes calldata context, uint256 chargedCost)
    internal
    returns (address sponsor, uint256 refund, bool settled)
  {
    if (context.length == 0) return (address(0), 0, false);
    uint256 id = abi.decode(context, (uint256));
    Quote storage quote = ledger.quotes[id];
    if (!quote.exists || quote.face != face) revert QuoteUnknown();
    sponsor = quote.sponsor;
    refund = chargedCost >= quote.quoted ? 0 : quote.quoted - chargedCost;
    emit GasQuoteSettled(id, sponsor, quote.quoted, refund);
    ledger.reserved -= quote.quoted;
    ledger.openBySponsor[sponsor] -= 1;
    delete ledger.quotes[id];
    settled = true;
  }

  /// @notice True while validation has debited this sponsor and postOp has not returned the unused quote.
  function hasOpenQuote(Ledger storage ledger, address sponsor) internal view returns (bool) {
    return ledger.openBySponsor[sponsor] != 0;
  }
}
