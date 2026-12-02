# Reimbursement pools

Status: accepted design, not yet implemented. The contracts still use the [ADR 0013](/specs/decisions/0013-checkpointed-reimbursement-claim-tokens.md) claim-share machine. This page is the target. Why: [ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md). Legal posture that this does not change: [ADR 0003](/specs/decisions/0003-reimbursement-only-retroactive-funding.md).

A fresh implementation session should replace the accounting to match this page. Do not preserve the old share price, claim-share ERC-20, or `grossContributions` reclaim beside it. The lazy sale does need a running product, a scale counter, and an epoch (see [Lazy sale](#lazy-sale)); that is not the old generation retirement and must not be bolted onto it.

## Vocabulary

- **Pool A (pool 0).** The project's pot. Scouts pay into it and receive for-sale tokens. The recipient may later take this cash. Later pools never add cash to it.
- **Pool B (pool 1).** The reimbursement pool. A later donor pays face value and receives pool-1 tokens. That payment is owed to pool-0 holders, pro rata. It is not a second pot the recipient can take.
- **Donated tokens.** A pool-0 forgo, or a normal donation. Not a pool. Pool B cannot buy them. They still redeem Pool A if the recipient refuses or never claims.
- **Unsold.** Tokens the next pool has not bought. A token carries two separate rights while unsold:
  - **for sale** — the next pool may buy it. Pool-0 tokens stay for sale after the recipient claims.
  - **pot redemption** — it may be burned for face value if the pot is released. This right dies when the recipient claims.
- **Owed withdrawal.** Cash a holder may pull because the next pool bought their tokens. This is not a redemption of Pool A.

User-facing words stay "fund as a scout," "donate normally," "reimburse," and "take your money back if the recipient never does." Do not put pool ids in the UI.

## Unit

One token equals one smallest unit of the payment token. Pool 0, pool 1, donated tokens, Pool A cash, and withdrawals all use that unit. There is no share price and no display-price multiplier in the contract. A price other than one payment-unit was rejected: nothing here is allowed to trade at another price, and a multiplier adds rounding without a new right.

## What is stored

One assurance contract. Internal balances, not an ERC-20 and not an ERC-1155 id per pool. `balanceOf` on a token standard would be stale until that holder interacts, which is the lie this design is getting rid of. View functions return settled (computed) balances.

Globals, updated in the same transaction as the money:

- `pot` — face value the recipient may claim. Zero once claimed or fully released.
- `potState` — open, claimed, or released.
- `unsoldSupply[poolId]` — for-sale face value not yet bought by the next pool.
- `donatedSupply`
- `P[poolId]` — the running product of `(1 − fraction sold)` over every purchase from that pool in the current epoch, scaled by `SCALE` (start at `SCALE`), and multiplied back up by `RESCALE` each time `scale` increments.
- `scale[poolId]` — how many times `P` has been multiplied back up in the current epoch (see [Lazy sale](#lazy-sale)). Resets to zero with the epoch.
- `epoch[poolId]` — increments when a purchase sells the whole unsold supply.
- `owed[poolId]` — cash paid in by purchases from that pool and not yet credited to any holder.
- `totalWithdrawable[poolId]` — cash credited to holders of that pool by settlement and not yet pulled.

Per holder, per pool id they have touched:

- stored balance, and the `(epoch, scale, P)` checkpoint it was stored at
- withdrawable cash (kept per pool so a later pool does not have to split it apart)

Per holder:

- donated balance

`MAX_POOL_ID` is 1. Minting pool 2 reverts. The sale rule must still be written as "pool N sells only to pool N+1," not as a hardcoded 0-to-1 check. Do not loop over pool ids. Settle the pool id named by the call.

Positions are `(holder, poolId)`. There is no transfer function, and no checkpoint-ready transfer hook. Holder-to-holder movement stays forbidden by ADR 0003. The hook in the old claim token was a seam this design does not copy.

## Conservation

Rounding (below) always errs in the contract's favor, so the identities are inequalities. Each slack is a few wei per settlement, never more.

While the pot is open:

```text
pot  >= unsoldSupply[0] + unsoldSupply[1] + donatedSupply     (equal before any purchase)
pot  >= sum of settled unsold + donated balances
totalWithdrawable[N] == sum over holders of their pool-N withdrawable cash
cash in the contract >= pot + owed[0] + totalWithdrawable[0] + owed[1] + totalWithdrawable[1]
```

`owed` and `totalWithdrawable` are two stages of the same money: settlement moves cash from the first to the second, and a withdrawal removes it from the second. `owed[1]` and `totalWithdrawable[1]` stay zero while pool 2 cannot be created. Keep it in the identity so the next pool does not invent a second cash rule.

After the recipient claims, `pot` is zero and no balance redeems anything from it. Unsold pool-0 tokens are still for sale, so `unsoldSupply[0]` stays meaningful; `unsoldSupply[1]` and `donatedSupply` no longer back anything. Cash in the contract is at least `owed[0] + totalWithdrawable[0]`.

**What rounding can and cannot do.** Every payout is capped by cash already set aside for it, and every rounding step favors the contract. So rounding, precision limits, or a hostile sequence of tiny purchases can at worst leave a few wei of dust or make a call revert. They can never pay anyone more than they put in, or pay one holder with another holder's money. Reviewers should be able to check that sentence against the code by inspection.

Any subtraction from `pot`, `unsoldSupply`, or `owed` that rounding could push below zero saturates at zero instead of reverting, and the payout is capped at what remains. Dust left in the contract after everyone has withdrawn is accepted; there is no sweep in this pass.

## Lazy sale

A purchase sells the same **fraction** of every unsold token, and later purchases sell a fraction of what is still unsold. Fractions therefore compound multiplicatively. An additive "sold per token" accumulator is wrong: with 100 unsold, a purchase of 50 then a purchase of 25 sells half and then half again, so a holder of 10 who never acted has sold 7.5, not 10.

A pool-(N+1) purchase of `allocated` from pool N, with `U = unsoldSupply[N]` before the purchase:

- **Whole supply, or all but crumbs.** If the purchase would leave at most `DUST` unsold (a small constant, for example 100 wei; tune it with the rounding fuzz test), it buys the whole supply: `allocated = U`. The payer is charged `U`, which is at most `DUST` above the maximum they named. Increment `epoch[N]`, reset `P[N]` to `SCALE` and `scale[N]` to zero, set `unsoldSupply[N]` to zero. Every holder checkpointed in an earlier epoch has sold everything. Without this rule, holders' rounded-down balances leave `unsoldSupply` a few wei above what anyone actually holds, and it never reaches zero.
- **Otherwise:** `P[N] = P[N] * (U − allocated) / U`, rounded **down** (holders keep less, sell more). Then, while `P[N] < SCALE / RESCALE`, multiply `P[N]` by `RESCALE` and increment `scale[N]`. Decrease `unsoldSupply[N]` by `allocated`.
- In both cases add `allocated` to `owed[N]`, and mint the buyer's pool-(N+1) tokens with a checkpoint at the current `(epoch[N+1], scale[N+1], P[N+1])`.

**Why the scale counter exists.** `P` only ever shrinks within an epoch, and it is stored with fixed precision. Without the counter, `P` eventually runs out of digits. Because there is no minimum contribution, someone can force that cheaply: with 2 wei unsold, buy 1, scout 1 more, buy 1, and repeat; each round halves `P` for a couple of wei plus gas. A floor that refused further partial purchases would then block reimbursement until someone bought the whole remainder. The counter (the same idea as Liquity's stability pool) removes that: when `P` gets small it is multiplied back up and the counter records that it was. Use `SCALE = 1e36` and `RESCALE = 1e9` (check overflow: a stored balance times `P` must fit in 256 bits for any realistic supply).

A holder at pool N settles on every action that touches that position — forgo, withdraw, a scout top-up, a redemption, a receipt refund — **before** changing their balance:

```text
if holder.epoch < epoch[N]:             remaining = 0
else if scale[N] == holder.scale:       remaining = floor(stored * P[N] / holder.P)
else if scale[N] == holder.scale + 1:   remaining = floor(stored * P[N] / (holder.P * RESCALE))
else:                                   remaining = 0      (two or more rescales: less than one wei is left)
sold    = stored − remaining
credit  = min(sold, owed[N])
owed[N] −= credit;  totalWithdrawable[N] += credit;  holder.withdrawable[N] += credit
stored  = remaining
checkpoint = (epoch[N], scale[N], P[N])
```

Because `remaining` is floored, a holder never keeps a fraction of a token that was sold. Because `P` is floored, holders collectively sell slightly more than `allocated`; the `min` against `owed[N]` and saturating subtraction absorb the difference. The `remaining = 0` branch for two or more rescales drops less than one wei per holder, in the contract's favor.

Alice holding 10 of 100 unsold tokens can sell only 1 when someone buys 10 pool-1 tokens. She cannot be the first in line to sell all 10. She cannot forgo the 1 that is already sold. She can forgo the other 9 after settling.

## Operations

**Scout purchase.** Allowed under the same buying rules as today, including after success until the recipient's claim window closes or acceptance closes, **but only while `potState` is open**. After the recipient claims, it reverts: the pot has been paid out once and there is no second claim. Settles any existing pool-0 position first, then adds to it. Increases `pot` and `unsoldSupply[0]`. Checkpoints at the current `(epoch[0], scale[0], P[0])`, so a late purchase is not already sold. The recognition receipt is unchanged and still carries no claim.

**Normal donation.** Only while `potState` is open, like a scout purchase. Increases `pot` and that buyer's donated balance. Does not mint pool-0 tokens and does not pass through forgo. (Today's contracts let people keep paying in after a claim and let the recipient claim again. That ends here. Paying the recipient more after the claim would be a separate tipping feature, not part of this design.)

**Forgo.** Pool 0 only, allowed before success, after success, and after the recipient claims; reverts only once the pot is released. Settle first. Convert the requested amount, up to the holder's settled unsold pool-0 balance, from for-sale to donated. Decrease `unsoldSupply[0]` by the same amount (saturating). Already-sold tokens and already-withdrawable cash stay. After the claim the donated balance redeems nothing, so forgoing then simply means "stop paying me back": later reimbursements go to the other scouts. Forgo at pool 1 reverts: a reimburser abandoning a claim is a different right, not specified here.

**Reimburse.** After success, while `unsoldSupply[0] > 0`, and not after the pot has been released. **Allowed after the recipient claims**: that is the main retroactive case. The payer names a maximum. The contract buys `allocated = min(maximum, unsoldSupply[0])`, except that a purchase leaving `DUST` or less unsold buys the whole supply (see [Lazy sale](#lazy-sale)). There is no minimum `P`; the scale counter handles precision. That is the only buyer, the only price, and the only allocation. The payer receives non-transferable pool-1 tokens of face value `allocated`. Their cash is `owed[0]`, not `pot`. Pool-1 tokens bought after the claim carry no pot redemption; the UI must present that purchase as a donation that reimburses scouts.

**Withdraw.** Settle the named pool, then pull that pool's withdrawable cash, decreasing `totalWithdrawable[N]` by the same amount (saturating). This does not restore tokens and does not decrease `pot`.

**Recipient claims.** Once. Pays `pot` only, to the authorized payout, under the existing window and authorization rules. Sets `potState = claimed`; a second claim reverts. Does not pay `owed`. Ends the pot-redemption right of every unsold balance at every level, including donated. Does not end pool-0 for-sale: later reimbursements still buy those tokens.

**Recipient refuses after success, or the claim window elapses.** Sets `potState = released`. Reimbursement stops. The pot is not given to the recipient, and it is not split by old claim shares. A holder settles, then burns their own unsold tokens at pool 0 or pool 1, and their donated tokens, and receives that face value from `pot` (capped at `pot`). Sold tokens are not in that balance; those holders use withdraw instead. The recognition receipt stays.

**Failure.** The existing receipt refund is the door. No purchase can have happened (reimbursement requires success), so every pool-0 balance is wholly unsold and `owed` is zero. Returning a receipt pays the caller's pool-0 and donated balance attributable to that receipt and burns those tokens. Track attribution simply: record each receipt's paid amount at purchase. A refund pays that amount and takes it from the holder's pool-0 balance first, then from their donated balance, never more in total than the receipt's amount. The order matters because a scout may have forgone (moved pool-0 tokens to donated) before the project failed; taking only from pool 0 would underflow. Receipts cannot move between holders (`PremintingERC1155` reverts holder-to-holder transfers), so the caller returning a receipt is always the person who paid for it.

Both sides of the cap are the same number. A pool-1 purchase reverts when `unsoldSupply[0]` is zero. A forgo reverts when it asks for more than that holder's settled unsold pool-0 balance. Neither walks the other list.

## Pool 2 is postponed, not implied

The N-to-N+1 check is there so that raising `MAX_POOL_ID` is a small change, not a rewrite. It is not one line: pool 1 would need its own `P`, `scale`, `epoch`, `owed`, and `totalWithdrawable`, already sized as arrays here, plus tests. Do not ship a pool factory, a loop, or an ERC-1155 token id per pool.

Opening pool N+1 later requires `unsoldSupply[N] == 0`. Equal supplies are the wrong test: forgo makes pool 0 and pool 1 unequal on purpose. New scout purchases must also have stopped, or pool 0 becomes unsold again and the "caught up" condition never stays true. That freeze is a product decision for the day pool 2 is wanted. It is not granted by deleting the assertion.

Pool C, if ever added, reimburses pool-B holders the same way pool B reimbursed scouts. There is still one pot. The latest unsold tokens are the only redemption of that pot. Earlier holders are already paid, or are owed a withdrawal. Nobody is paid more than they put in. There is still no choice of which pool to reimburse: only the earliest not-yet-full pool is for sale. That rule is what keeps a longer chain from becoming seniority or a market.

## Events and clients

Emit enough to reconstruct, without reading stale storage: scout purchase, normal donation, forgo, pool purchase (buyer, pool id bought from, allocated amount, new `P`, new scale, new epoch), holder settlement (holder, pool id, sold amount), withdrawal, pot claimed, pot released, token redemption (holder, pool id or donated, amount). Reuse existing receipt events for the ERC-1155 itself.

SDK folds that assume claim shares, generations, or a `grossContributions` reclaim have to follow these events. A client can compute any holder's settled balance from the purchase events using the same `P`/scale/epoch formula. The UI must not show a voided or sold claim as collectible. Copy does not need to explain pools.

Choices the UI offers:

- **After success, before the claim:** donating normally is the default (the money goes to the creator). Reimbursing is a clearly labeled alternative, worded like "pay back the early backers (doesn't go to the creator)."
- **After the claim:** only reimbursing is offered. Scouting and normal donating are closed.
- **After release:** neither; holders redeem or withdraw.

## Tests that define done

- A scout and a normal donor both get their own principal back if the recipient refuses or the window elapses, and the scout does not receive the donor's money.
- A partial reimbursement pays each scout only their pro-rata share, including a scout who has not yet interacted. A second scout cannot drain the new cash by acting first.
- **Two partial reimbursements with no holder action between them:** 100 unsold, Alice holds 10, purchases of 50 then 25. Alice settles to 7.5 sold (within a wei) and 2.5 unsold, and the sum over all holders' withdrawals never exceeds `owed[0]`.
- **Full buyout then new scouts:** a purchase of the whole supply bumps the epoch; a later scout purchase is unsold; an old holder who settles after both sees everything sold and nothing of the new scout's.
- Forgo after a partial purchase settles the sold slice, converts only the unsold remainder, and does not let `unsoldSupply` go below what pool 1 has already bought.
- A scout top-up after a partial reimbursement settles the old position first; the new amount is not already sold, and the next reimbursement includes it.
- A fully reimbursed scout's redemption of the pot pays nothing. The pool-1 donor redeems that principal if the recipient never takes it, and gets nothing if the recipient does take it.
- The recipient cannot claim `owed` cash. A scout can still withdraw after the recipient claims.
- **Reimbursement after the claim** succeeds, pays scouts pro rata, and the resulting pool-1 tokens redeem nothing.
- Reimbursement after the pot is released reverts.
- **Rounding fuzz:** random scout amounts, forgo, and purchases; the conservation inequalities hold after every step; no withdrawal or redemption reverts on underflow; leftover dust is bounded by a few wei per settlement.
- **Cheap `P`-shrinking attack:** repeat "scout 1 wei, reimburse 1 wei" with tiny unsold supply until `P` has rescaled several times. Then a large scout purchase followed by a partial reimbursement succeeds and pays every holder their correct pro-rata share. Holders checkpointed one rescale back settle correctly; holders two or more back settle to everything sold.
- A reimbursement that would leave `DUST` or less unsold buys the whole supply, bumps the epoch, and charges at most `DUST` above the named maximum.
- After the recipient claims, a scout purchase, a normal donation, and a second claim all revert; a reimbursement and a forgo succeed.
- **Forgo, then failure:** a scout forgoes part of their tokens before the project fails; returning the receipt refunds the full paid amount, taken from pool 0 then donated, with no underflow.
- `owed[N] + totalWithdrawable[N]` only decreases through withdrawals, and `totalWithdrawable[N]` always equals the sum of holders' pool-N withdrawable cash.
- Pool 2 cannot be minted.
- No function walks holders. A purchase with many holders is one transaction whose gas does not depend on holder count.
