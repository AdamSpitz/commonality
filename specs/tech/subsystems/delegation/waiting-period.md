# Donor-set waiting period

A donor may set one delay, including zero, on a note. A delay above zero means the delegate cannot pay a project in the same transaction. He schedules the whole note. The deadline is fixed then: `block.timestamp +` that note's delay. When the delay ends, anyone may complete that spend. She can release it early or cancel it. The delegate can cancel it. This file is the rule the contracts follow. Accepted in [ADR 0033](/specs/decisions/0033-one-delay-per-note.md), which supersedes spend classification.

The delay is her control over one delegate's spends. It is not a second escrow, and it does not interpret a sentence of intent. Cause-level intent stays a [NoteIntent](/hardhat/contracts/delegation/NoteIntent.sol) attestation. The schedule records the project and the amount.

## Where the delay lives

`spendPolicies[noteId]` stores one `delay`, in seconds. A note with no policy has delay zero. She changes it in place with `setSpendDelay`. That write does not read or move `pendingSpends`. A spend already scheduled keeps the deadline it was given. Setting the delay to zero does not make that in-flight spend immediate. She approves it if she wants it paid now.

`delegate` still creates a note with delay zero. `delegateWithDelay` is the same delegation with a delay. `setSpendDelay` is donor-only.

`splitNote` is controller-only on a cash note. It moves part of the amount to a new note with the same donor and delegate and copies that one delay. A note with a pending spend cannot be split. Partial takeback copies the same delay onto the slice she holds. See [partial-takeback.md](./partial-takeback.md).

`replaceDelegate` clears a pending schedule and keeps the same note id. `newDelay` is the delay for later schedules only. It does not revive or retarget a spend that was cleared. `revoke` clears a pending schedule and leaves the note undelegated.

## One schedule for the whole note

The delegate schedules one project for the whole note: primary market, ERC-1155 contract, token id, and count. He splits first when he wants to send only part of the money. Scheduling and completion both revert unless that count's current price equals the note's balance. A second schedule on the same note reverts.

Delay zero spends in that transaction and stores no pending row. There is nothing to cancel. `purchaseFromPrimaryMarket` still spends immediately when the delegate's delay is zero and no spend is pending. When the delay is above zero, that direct purchase reverts `SpendMustBeScheduled`. The delegate uses `scheduleSpend`. The donor spending an undelegated note ignores the delay.

After `deadline`, `executeScheduledSpend` is permissionless. It pays the saved purchase. If the spend is not due, it reverts `SpendNotDue`. It does not revise the deadline and it does not return success. The donor can pay immediately with `approveScheduledSpend(noteId, expectedNonce)`, using the schedule nonce she reviewed. If the schedule has been replaced, the approval reverts with `StaleScheduledSpend`. If the purchase reverts, the schedule stays pending, anyone may retry, and the deadline does not move.

The saved purchase is the only spend that execution authorizes. The purchase path skips the controller and delay checks only for that note, and only after the market, token, id, and count match the stored schedule. That authorization is cleared before the market call. It is not a contract-wide bypass.

`cancelScheduledSpend` is the donor or the current delegate. Replacing or revoking the delegate also clears the pending spend.

## Recurring pledges

A standing pledge stores one `spendDelay`. Each note it mints copies that delay. `updateSpendPolicy` changes what later notes receive. Notes already minted keep the delay they were born with. She can still edit those notes in place.

The deposit screen prefills 72 hours as the one wait before a delegated spend completes. A new standing pledge passes that value as `spendDelay`. A one-shot delegation uses `delegateWithDelay` with that value instead of `delegate`, which would store 0. She can change the prefill before submitting, including to 0. The note page shows the delay stored on the note, not this prefill. The contract default when a caller omits the delay remains 0.

## Events

| Event | When |
|---|---|
| `SpendDelaySet` | She sets the delay on a note |
| `SpendScheduled` | A pending spend is recorded. `nonce` identifies that schedule. `deadline` is fixed |
| `SpendCancelled` | She or the delegate cancels it |
| `SpendScheduleCleared` | Revoke or replacement drops it |
| `SpendExecuted` | Approve or permissionless completion pays the project. `early` is true for her approval |

`StandingPledgeCreated` carries `spendDelay`. `PledgeSpendPolicyUpdated` records a later edit of that one delay.

`effectivePendingSpendDeadline` reads the stored deadline. It does not recompute one.

## What a project page should show

`SpendScheduled` is a pending contribution of the note's full amount until `SpendExecuted`, `SpendCancelled`, or `SpendScheduleCleared`. The project page shows the amount and the deadline as money that can still be cancelled. It does not count as raised.

## Out of scope

There is no fine list, no second delay, no flagger, and no strict mode. Spend classification is gone; see [spend-classification.md](./spend-classification.md). Refund authority is [revocation.md](./revocation.md).
