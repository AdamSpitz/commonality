# Reimbursement pools

Shares freeze at the first reimbursement ([ADR 0030](/specs/decisions/0030-freeze-reimbursement-shares.md)).
There is no pool id, no running product `P`, and no accounting version. Why the economic idea is a pool:
[ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md). Legal posture:
[ADR 0003](/specs/decisions/0003-reimbursement-only-retroactive-funding.md).

## Vocabulary

- **Pot.** Scout payments and normal donations, held for the recipient until they claim. After release, the same balance pays redemptions.
- **Scout shares.** Cost a holder paid as a scout and has not forgone or refunded. Frozen once `totalReimbursed > 0`. Not burned on redemption; marked in `redeemedScoutShares` so the denominator stays fixed. These are outstanding repayment claims, not tokens for sale.
- **Reimburser balance.** Cost a later donor paid to pay down scout claims. Not part of the pot. Redeemed in full if the pot is released.
- **Donated balance.** A normal donation, or scout shares forgone before the first reimbursement. Not reimbursable. Still in the pot until claim or release.
- **Earned reimbursement.** `floor(shares * totalReimbursed / totalScoutShares)`.
- **Withdrawable.** Earned minus `reimbursementsWithdrawn`.

User-facing words stay "fund as a scout," "donate normally," "reimburse," and "take your money back if the recipient never does." Do not put pool ids in the UI. There are none.

## Timeline

| Phase | Scout | Donate normally | Reimburse | Forgo |
|---|---|---|---|---|
| Before success, no reimbursement yet | yes | yes | no | yes |
| After success, before the claim, no reimbursement yet | no | yes | yes | yes, until the first reimbursement |
| After the first reimbursement, before the claim | no | yes | yes | no (`ReimbursementAlreadyStarted`) |
| After the claim | no | no | yes | no |
| After release, or failure | no | no | no | no |

Scouting closes at success. A scout contribution reverts if success is recorded or the condition currently reports success. `reimburse` records success first if the condition reports it.

The recipient claims once. Claiming pays them `pot` and ends normal donations. After the claim, only reimbursement remains. More funding for the recipient is a new project.

Success, once noted, stays noted. A purchase that satisfies the condition records success and starts the claim window in the same transaction. For conditions that turn successful outside the purchase flow, `noteSuccess` or another successful lifecycle action can record it. Failure before recorded success is terminal: later condition changes cannot revive the project. An expired claim window (`succeededAt + unclaimedProceedsWindow`, default 365 days) makes the pot effectively released even before someone records it. Expiry does not release a pot already claimed.

`refuse` before recorded success records failure and enables receipt refunds. If the condition has already succeeded, refusal records success and releases the pot.

## Entitlement

One calculation, after shares are frozen:

- earned = `floor(shares * totalReimbursed / totalScoutShares)`
- withdrawable = earned − already withdrawn
- unreimbursed value = `floor(shares * (totalScoutShares − totalReimbursed) / totalScoutShares)`

Both floors round down, so the sums cannot exceed `totalReimbursed` and the pot. Rounding dust stays in the contract. There is no sweep.

The ratio is the mechanism on purpose. `reimburse` must stay O(1) in the number of scouts. Writing each scout's credit during reimbursement would be O(n), and scout balances are a mapping, so there is no list to walk unless every purchase also appends to one. Do not replace the ratio with a loop.

Before the first reimbursement, `forgoReimbursement` and `forgoAllReimbursement` move scout shares into the holder's donated balance. The pot does not move. After `totalReimbursed > 0`, forgo reverts.

On a released pot, a scout redeems unreimbursed value for the shares they name. Those shares are marked redeemed, not burned. The reimburser is repaid their balance from the pot. Scouts keep reimbursement they already earned. The backing relation is pot = scout shares + donations ≥ unreimbursed scout value + reimbursements paid + donations, before rounding. Dust can remain.

`MAX_TOTAL = 2^96`. A payment that would push `totalPaid` above it reverts.

## What is stored

`totalScoutShares`, `totalReimbursed`, `donatedSupply`, `pot`, `potState`, `totalPaid`, `succeededAt`, `failureRecorded`.

Per address: `scoutShares`, `redeemedScoutShares`, `reimbursementsWithdrawn`, `reimburserBalance`, `donatedBalance`.

Views: `reimbursementEarnedBy(shares)`, `earnedReimbursement(holder)`, `withdrawableReimbursements`, `unreimbursedValue(shares)`, `outstandingReimbursementTotal`, `futureReimbursementClaims`.

## Calls and events

- Scout purchase: `recordPrimaryPurchase`. Event `PoolScoutPurchased(holder, amount, shares)`.
- Normal donation: `recordNormalPurchase` / `donateNormallyERC1155`. Event `PoolNormalDonation`.
- `reimburse(buyer, maximum, requirePotOpen)`. No pool id. Event `PoolPurchased(buyer, amount, totalReimbursed)`.
- Forgo: `PoolForgone(holder, amount, shares)`.
- `withdrawReimbursement` / `withdrawReimbursementTo`: `PoolWithdrawal(holder, to, amount)`.
- Claim: `PoolClaimed`. Release: `PoolReleased`. Failure: `PoolFailureRecorded`.
- Receipt refund (failure only, and only while `totalReimbursed` is zero): burns that holder's scout and donated balances for the refunded value. Event `PoolReceiptRefund`.
- Redemption: `PoolRedeemed(holder, kind, shares, amount)` with kind 0 scout, 1 reimburser, 2 donated.

## Notes

A receipt note's scout shares are its contribution. `DelegatableNotes` reads `reimbursementEarnedBy(contribution) − withdrawn` as `claimableReimbursement`. Per-receipt floors cannot total more than the repayment credited to the custody address.

Cash notes can split. Receipt notes cannot (`ReceiptsStayWhole`). A reimbursement, refund, or redemption pays a new cash note that copies the receipt's donor, delegate, and spending rules. `redeemPoolIntoNote` pays unreimbursed principal plus uncollected reimbursement and closes the receipt. The receipt ERC-1155 stays in DelegatableNotes custody.

There is no `PoolNoteAccounting` companion and no legacy accounting adapter. Old logs are not reinterpreted; there is no deployed generation to keep.
