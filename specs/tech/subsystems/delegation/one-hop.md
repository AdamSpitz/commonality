# One-hop delegation

Accepted in [ADR 0016](/specs/decisions/0016-one-hop-delegation.md), amended by [ADR 0031](/specs/decisions/0031-notes-store-donor-and-delegate.md).

A note stores `donor` and `delegate`. Zero `delegate` means the donor directs the note. There is no chain hash and no owners array on calls.

The donor appoints a delegate with `delegate(noteId, delegateTo, amount)`. A partial amount is allowed only on a cash note. It returns one id: the original note when the whole balance moves, or a new note for the split amount. The delegate can spend the note or `revoke` to hand it back. The delegate cannot add another address.

The donor replaces the delegate with `replaceDelegate(noteId, newDelegate, newDelay)`. The note id does not change. There is no partial replacement. To give part of a cash note to a new delegate, `delegate` that part first.

`revoke(noteId)` may be called by the donor or the delegate. `revokeMany(noteIds)` takes ids only.

A recurring pledge still mints a note with that period's donor and delegate. Replacing the delegate on a minted note does not change later mints.

Purchases, refunds, and reimbursements copy the receipt's donor and delegate onto the cash note they mint. They do not copy a longer chain, because there is none.

Not in this rule: an off-chain UI where the current delegate names a proposed successor for the donor to sign. The waiting period, spend classification, and partial takeback stay in their own items. Revocation of receipts and refunds is [revocation.md](./revocation.md).
