# Partial takeback

The donor can take part of a delegated cash note back without ending the delegate's authority over the rest. Receipts stay whole (`ReceiptsStayWhole`). There is no separate approval that lets the delegate break a rule for one payment.

A wait is still [waiting-period.md](./waiting-period.md). **Approve now** pays a pending spend, including one that is only unmarked because the beneficiary is not on her fine list. A block still has no schedule. The delegate's blocked spend reverts. She takes an amount back and pays it herself from the note she then holds. That does not change the delay, the fine list, the flaggers, strict mode, or a block on the note that stays delegated.

## Call

`partialTakeback(noteId, amount)` returns the new note id.

The caller is the donor. The note is delegated. A note she already holds is not a takeback. She spends or reclaims it.

`amount` is greater than zero and less than the note's balance. The whole balance is `revoke`, not this call. The note must be a cash note.

If a spend is pending on the note, the call reverts. It does not clear that spend. She can cancel the spend, or revoke the whole note. `replaceDelegate` is separate and is not partial.

## What moves

The original note keeps its id, its delegate, and its spend policy. Its balance decreases by `amount`.

The amount she names is a new note. Its donor is hers and its delegate is zero, so a delay or a block does not apply to a purchase she submits from it. The new note receives the spend policy the split copies: delay, unsuspicious delay, strict mode, flaggers, and the fine list. Those fields do not constrain her while she holds the note. If she delegates it again, they are still there.

This does not apply to a receipt. She can `revoke` the whole receipt, or `replaceDelegate` on the whole receipt. After a refund or reimbursement comes out as cash, she can take part of that cash back.

## Events and fold

In the same transaction:

1. `NoteCreated` for the new note, with her as donor, delegate zero, and the slice's amount and token.
2. `NoteSplit(fromNoteId, newNoteId, amount)`.

Do not emit `NoteRevoked` for either note. There is no `ChainSplit`.

`foldDelegationState` leaves the parent delegate as it was and reduces the parent balance. The slice stays undelegated.

## Product names

Her full action is **takeback**. It is still the `revoke` function and the `NoteRevoked` event. Her partial action is **partial takeback**. The delegate's use of `revoke` is him handing the note back, not a takeback.
