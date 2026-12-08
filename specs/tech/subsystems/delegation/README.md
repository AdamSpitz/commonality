# Delegation system spec

## Overview

The `DelegatableNotes` contract lets users deposit tokens and delegate spending authority one hop. Alice deposits, then delegates to Bob. Bob can spend the note or hand it back. Bob cannot delegate to Carol. Alice replaces Bob on the same note id. See [one-hop.md](./one-hop.md) and [ADR 0031](/specs/decisions/0031-notes-store-donor-and-delegate.md).

A note stores `donor` and `delegate` (zero if undelegated). There is no chain hash and no owners array in calls. Cash notes can split. Receipts stay whole.

See [ui.md](./ui.md) for the UI spec. For standing-order/recurring pledges built on top of notes, see [recurring-pledges.md](./recurring-pledges.md) (product view: [specs/product/recurring-pledges.md](/specs/product/recurring-pledges.md)). For the donor-set delay on delegated spends, see [waiting-period.md](./waiting-period.md). For classifying those spends as unsuspicious, unmarked, or suspicious, see [spend-classification.md](./spend-classification.md) and [ADR 0017](/specs/decisions/0017-spend-classification.md). For the donor taking part of a delegated note back, see [partial-takeback.md](./partial-takeback.md). For one Takeback covering the receipts and refunds that came out of a note, see [revocation.md](./revocation.md).

---

## Who may call

Access is three checks:

- `_requireDonor` — the address that deposited the funds.
- `_requireDelegate` — the current delegate. Reverts if the note is undelegated.
- `_requireController` — the delegate if one is set, otherwise the donor. Public view: `controllerOf`.

`delegate` is donor-only and only on an undelegated note (or on a cash split that creates a new undelegated note for the amount). `replaceDelegate` is donor-only and only when a delegate is already set. `revoke` is donor or delegate.

---

## Events

The indexer stores raw `DelegatableNotes` events. It does not reconstruct notes.

| Event | When |
|---|---|
| `NoteCreated(id, donor, delegate, amount, token, tokenType, tokenId)` | Deposit, split child, purchase output, refund, or reimbursement cash note. `delegate` is zero when undelegated |
| `NoteSplit(from, new, amount)` | Part of a cash note moved to a new id |
| `NoteDelegated(id, delegate)` | Donor appointed a delegate, or replaced one in place |
| `NoteRevoked(id, revoker)` | Donor took the note back, or the delegate handed it back |
| `NotePartiallyTakenBack` | Donor took an amount back. Parent stays delegated. The slice is a new undelegated note |
| `NoteConsumed` | Note amount reduced or deleted by a spend |
| `FundsReclaimed` | Donor withdrew an undelegated note |
| `ERC1155Purchased` | Purchase completed. The receipt's `NoteCreated` already carries the payment note's donor and delegate |
| `RefundedIntoNote` | Failed-project receipt refunded into a cash note with the receipt's donor and delegate |
| `ReimbursementClaimedIntoNote` | Successful-project reimbursement withdrawn into a cash note with the receipt's donor and delegate. The receipt stays active |

Gone: `ChainSplit`, `NoteSplitSameChain`, `NotePartiallyTakenBack` as a chain event, `NoteDelegateReplaced`.

### SDK fold

`foldDelegationState(events)` keeps `Map<noteId, NoteState>`. Each note has `donor` and `delegate`, not a chain array.

- `NoteCreated` sets donor, delegate, amount, and token fields from the event.
- `NoteSplit` reduces the parent amount. The child was already `NoteCreated`.
- `NoteDelegated` sets `delegate` on that id.
- `NoteRevoked` clears `delegate`.
- `NotePartiallyTakenBack` reduces the parent balance. The slice stays undelegated.
- `NoteConsumed` / `FundsReclaimed` mark the note inactive.
- Purchase, refund, and reimbursement outputs do not need a second chain-copy pass. `NoteCreated` already names donor and delegate.

`getDelegationChain` remains for callers that want a two-link view: donor, then delegate if set. It is not a stored hash and it is not an argument to contract calls.

`Note.owner` is the controller (delegate if set, otherwise donor). `Note.rootOwner` is an alias of `donor`.

---

## SDK API

```typescript
getNote(machinery, noteId): Promise<Note | null>
getNotesByOwner(machinery, ownerAddress): Promise<Note[]>  // controller
getNotesByRoot(machinery, donorAddress): Promise<Note[]>

depositETH(clients, contract, { amount })
delegateNote(clients, contract, { noteId, delegateTo, amount })
replaceDelegate(clients, contract, { noteId, newDelegate, newDelay })
revokeNote(clients, contract, { noteId })
revokeMany(clients, contract, { noteIds })
partialTakeback(clients, contract, { noteId, amount })
reclaimFunds(clients, contract, noteId)
purchaseFromPrimaryMarketWithNotes(clients, contract, { purchaseShares, tokenId, count, ... })
refundNote(clients, contract, { noteId, primaryMarket })
claimNoteReimbursement(clients, contract, { noteId, primaryMarket })
```

`PurchaseShare` is `{ noteId, shares }`. No owners array.

---

## Example

```
1. Alice deposits 1 ETH     → Note 1, donor Alice, delegate 0
2. Alice delegates to Bob   → Note 1, same id, delegate Bob
3. Alice replaces Bob       → Note 1, same id, delegate Carol
4. Alice revokes            → Note 1, delegate 0
```

Bob cannot delegate onward. A partial `delegate` on a cash note mints a new id for that amount and leaves the remainder on the original id. A receipt cannot be split.
