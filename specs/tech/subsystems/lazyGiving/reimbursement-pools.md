# Reimbursement pools

Status: accepted design, not yet implemented. The contracts still use the [ADR 0013](/specs/decisions/0013-checkpointed-reimbursement-claim-tokens.md) claim-share machine. This page is the target. Why: [ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md). Legal posture that this does not change: [ADR 0003](/specs/decisions/0003-reimbursement-only-retroactive-funding.md).

A fresh implementation session should replace the accounting to match this page. Do not preserve the old share price, claim-share ERC-20, or `grossContributions` reclaim beside it. The lazy sale needs one running product per pool (see [Lazy sale](#lazy-sale)); that is not the old generation retirement and must not be bolted onto it. There is no epoch, no scale counter, and no dust rule: closing scouting at success makes them unnecessary (see [Why the arithmetic stays simple](#why-the-arithmetic-stays-simple)).

## Vocabulary

- **Pool A (pool 0).** The project's pot. Scouts pay into it and receive for-sale tokens. The recipient may later take this cash. Later pools never add cash to it.
- **Pool B (pool 1).** The reimbursement pool. A later donor pays face value and receives pool-1 tokens. That payment is owed to pool-0 holders, pro rata. It is not a second pot the recipient can take.
- **Donated tokens.** A pool-0 forgo, or a normal donation. Not a pool. Pool B cannot buy them. They still redeem Pool A if the recipient refuses or never claims.
- **Unsold.** Tokens the next pool has not bought. A token carries two separate rights while unsold:
  - **for sale** — the next pool may buy it. Pool-0 tokens stay for sale after the recipient claims.
  - **pot redemption** — it may be burned for face value if the pot is released. This right dies when the recipient claims.
- **Owed withdrawal.** Cash a holder may pull because the next pool bought their tokens. This is not a redemption of Pool A.

User-facing words stay "fund as a scout," "donate normally," "reimburse," and "take your money back if the recipient never does." Do not put pool ids in the UI.

## Timeline

| Phase | Scout | Donate normally | Reimburse | Forgo |
|---|---|---|---|---|
| Before success | yes | yes | no | yes |
| After success, before the claim | **no** | yes (goes to the creator) | yes (goes to scouts) | yes |
| After the claim | no | no | yes | yes |
| After release, or failure | no | no | no | no |

Scouting closes at success. A scout is someone who took the risk before anyone knew the project would happen; money arriving after success takes no such risk and would only compete with the real scouts for reimbursement. Normal donations stay open until the claim so popular projects can still be overfunded; they carry no reimbursement right, so they dilute nobody.

The recipient claims once. After that, the creator cannot receive more money through this project; only reimbursing scouts remains. More funding for the creator is a new project. The UI must say where the money goes before anyone pays.

**Success is final once noted.** Rules here read the assurance contract's own record of success, never the condition's live answer. The first time money moves because of success (`noteSuccess`, the claim, a reimbursement, a refusal), the contract records success permanently. That record is what closes scouting, opens reimbursement, and blocks failure refunds. If the condition implements `ISuccessLockable` (today, `CancellableCondition`), the contract locks it in the same transaction, so other readers (the content registry, the veto module) see the same final answer.

The lock is needed because some conditions can change their answer. A third-party content project's success depends on live channel state: the creator can release control and take it back, which starts a new veto window, and the factory owner can lengthen the window. Without the lock, success could flip back to "not yet," and a veto could then fail the project after its money had been claimed. Value-threshold and work-funding conditions cannot change once they succeed. An oracle condition is only as final as its oracle, and the record protects the contract either way.

Before success is noted, a third-party project can still be vetoed through a release and retake. No money has moved on success at that point, so this behaves like an ordinary veto. Anyone may call `noteSuccess` to make success final earlier.

## Unit and limits

One token equals one smallest unit of the payment token. Pool 0, pool 1, donated tokens, Pool A cash, and withdrawals all use that unit. There is no share price and no display-price multiplier in the contract. A price other than one payment-unit was rejected: nothing here is allowed to trade at another price, and a multiplier adds rounding without a new right.

Supported payment tokens: plain ERC-20s with any number of decimals and no transfer fees or rebasing (the existing assurance-contract assumption).

`MAX_TOTAL = 2^128`. Any purchase or donation that would push `pot`, or the total ever paid into the contract, above it reverts. This is far above any real amount and exists so the bounds below are provable.

## What is stored

One assurance contract. Internal balances, not an ERC-20 and not an ERC-1155 id per pool. `balanceOf` on a token standard would be stale until that holder interacts, which is the lie this design is getting rid of. View functions return settled (computed) balances.

Globals, updated in the same transaction as the money:

- `pot` — face value not yet paid out of the pot. While open, the amount the recipient may claim. Zero after the claim. After release, the amount not yet redeemed.
- `potState` — open, claimed, or released.
- `unsoldSupply[poolId]` — for-sale face value not yet bought by the next pool.
- `donatedSupply`
- `P[poolId]` — the running product of `(1 − fraction sold)` over every purchase from that pool, scaled by `SCALE` (start at `SCALE`). Zero once the whole supply has been bought.
- `owed[poolId]` — cash paid in by purchases from that pool and not yet credited to any holder.
- `totalWithdrawable[poolId]` — cash credited to holders of that pool by settlement and not yet pulled.

Per holder, per pool id they have touched:

- stored balance, and the `P` checkpoint it was stored at
- withdrawable cash (kept per pool so a later pool does not have to split it apart)

Per holder:

- donated balance

`MAX_POOL_ID` is 1. Minting pool 2 reverts. The sale rule must still be written as "pool N sells only to pool N+1," not as a hardcoded 0-to-1 check. Do not loop over pool ids. Settle the pool id named by the call.

Positions are `(holder, poolId)`. There is no transfer function, and no checkpoint-ready transfer hook. Holder-to-holder movement stays forbidden by ADR 0003. The hook in the old claim token was a seam this design does not copy.

## Lazy sale

A purchase sells the same **fraction** of every unsold token, and later purchases sell a fraction of what is still unsold. Fractions therefore compound multiplicatively. An additive "sold per token" accumulator is wrong: with 100 unsold, a purchase of 50 then a purchase of 25 sells half and then half again, so a holder of 10 who never acted has sold 7.5, not 10.

A pool-(N+1) purchase of `allocated` from pool N, with `U = unsoldSupply[N]` before the purchase:

- **Whole supply** (`allocated == U`): set `P[N] = 0` and `unsoldSupply[N] = 0`. Every holder has sold everything.
- **Otherwise:** `P[N] = ceil(P[N] * (U − allocated) / U)`. Decrease `unsoldSupply[N]` by `allocated`.
- In both cases add `allocated` to `owed[N]`, and mint the buyer's pool-(N+1) tokens with a checkpoint at the current `P[N+1]`.

All products use a full-precision multiply-then-divide (OpenZeppelin `Math.mulDiv` with the stated rounding), so nothing overflows and nothing is divided before it is multiplied.

A holder at pool N settles on every action that touches that position — forgo, withdraw, a redemption, a receipt refund — **before** changing their balance:

```text
if holder.P == 0:   remaining = 0
else:               remaining = ceil(stored * P[N] / holder.P)
exact_floor       = floor(stored * P[N] / holder.P)
unsoldSupply[N]  += remaining − exact_floor        (0 or 1; see below)
sold    = stored − remaining
credit  = min(sold, owed[N])                        (never binds; defensive)
owed[N] −= credit;  totalWithdrawable[N] += credit;  holder.withdrawable[N] += credit
stored  = remaining
checkpoint = P[N]
```

Alice holding 10 of 100 unsold tokens can sell only 1 when someone buys 10 pool-1 tokens. She cannot be the first in line to sell all 10. She cannot forgo the 1 that is already sold. She can forgo the other 9 after settling.

### Rounding direction

Every rounding step makes holders look as if they **sold slightly less** (kept slightly more unsold), never more. Concretely, `P` rounds up and `remaining` rounds up. When a settlement rounds a holder's remaining balance up by one unit, that unit is added back to `unsoldSupply`, so `unsoldSupply` keeps matching what holders actually hold and later purchases price it correctly.

Consequences:

- **Reimbursement cash always covers every withdrawal, in any order.** The total holders can ever be credited as sold is at most the total bought. Who settles first does not matter. The `min` against `owed` is a guard that tests assert never binds.
- **The rounding shortfall lands on the pot, and only matters on release.** The units added back to `unsoldSupply` are not backed by pot cash. If the recipient claims, that is irrelevant, because nothing redeems the pot. If the pot is released, the last redeemers can be short by at most one unit per settlement that rounded up, across all holders. Redemptions are capped at `pot`.
- Any rounding leftover in `owed` after everyone has withdrawn stays in the contract as dust. There is no sweep in this pass.

### Why the arithmetic stays simple

Because scouting closes at success, and reimbursement starts only after success, no new pool-0 tokens appear once `P[0]` starts to shrink. Every holder's unrounded remaining balance is their original holding times `P / SCALE`. While at least one unit is unsold, that sum is at least 1, and no holder's original holding exceeds `MAX_TOTAL`. So:

```text
P >= SCALE / MAX_TOTAL     whenever unsoldSupply > 0
```

With `SCALE = 1e76` and `MAX_TOTAL = 2^128 ≈ 3.4e38`, `P` never falls below about `2.9e37`. Rounding `P` up changes any holder's balance by less than `MAX_TOTAL / SCALE`, which is far below one unit per purchase. `P` fits in 256 bits, and `mulDiv` handles the intermediate products. Nobody can make `P` run out of digits, so there is no scale counter and no minimum `P`.

This argument depends on the scout set being frozen before the first reimbursement. Reopening scouting after success would reopen the cheap "scout a unit, reimburse a unit" attack that shrinks `P` without bound, and would need a scale counter (as in Liquity's stability pool) back.

## Conservation

While the pot is open:

```text
pot  >= donatedSupply + sum of settled unsold balances − (units added back by settlement rounding)
totalWithdrawable[N] == sum over holders of their pool-N withdrawable cash
sum of credits ever made to pool-N holders <= sum of allocated ever bought from pool N
cash in the contract >= pot + owed[0] + totalWithdrawable[0] + owed[1] + totalWithdrawable[1]
```

`owed` and `totalWithdrawable` are two stages of the same money. Settlement moves cash from the first to the second, and a withdrawal removes it from the second. `owed[1]` and `totalWithdrawable[1]` stay zero while pool 2 cannot be created. Keep them in the identity so the next pool does not invent a second cash rule.

After the recipient claims, `pot` is zero and no balance redeems anything from it. Unsold pool-0 tokens are still for sale, so `unsoldSupply[0]` stays meaningful; `unsoldSupply[1]` and `donatedSupply` no longer back anything. Cash in the contract is at least `owed[0] + totalWithdrawable[0]`.

**What rounding can and cannot do.** Rounding can leave dust in the contract. If the pot is released, it can leave the last redeemers short by at most one unit per earlier rounded-up settlement. It cannot pay anyone more than they put in. It cannot make one scout's reimbursement depend on whether another scout withdrew first. It cannot make a reimbursement revert.

Any subtraction from `pot`, `unsoldSupply`, `owed`, or `totalWithdrawable` that rounding could push below zero saturates at zero instead of reverting, and the payout is capped at what remains.

## Operations

**Scout purchase.** Before success only (and under the existing buying rules). Settles any existing pool-0 position first (a no-op, since nothing can have been bought yet), then adds to it. Increases `pot` and `unsoldSupply[0]`. Checkpoints at `P[0]`, which is still `SCALE`. The recognition receipt is unchanged and still carries no claim.

**Normal donation.** Before success, and after success until the recipient claims, acceptance closes, or the claim window closes. Increases `pot` and that buyer's donated balance. Does not mint pool-0 tokens and does not pass through forgo. (Today's contracts let people keep paying in after a claim and let the recipient claim again. That ends here.)

**Forgo.** Pool 0 only. Allowed before success, after success, and after the recipient claims; reverts once the pot is released or the project has failed. Settle first. Convert the requested amount, up to the holder's settled unsold pool-0 balance, from for-sale to donated. Decrease `unsoldSupply[0]` by the same amount (saturating). Already-sold tokens and already-withdrawable cash stay. After the claim, the donated balance redeems nothing, so forgoing then simply means "stop paying me back": later reimbursements go to the other scouts. Forgo at pool 1 reverts: a reimburser abandoning a claim is a different right, not specified here.

**Reimburse.** After success, while `unsoldSupply[0] > 0`, and not after the pot has been released. **Allowed after the recipient claims**: that is the main retroactive case. The payer names a maximum, which is a hard maximum. The contract buys `allocated = min(maximum, unsoldSupply[0])` and charges exactly `allocated`. That is the only buyer, the only price, and the only allocation. The payer receives non-transferable pool-1 tokens of face value `allocated`. Their cash is `owed[0]`, not `pot`. Pool-1 tokens bought after the claim carry no pot redemption; the UI must present that purchase as a donation that reimburses scouts.

**Withdraw.** Settle the named pool, then pull that pool's withdrawable cash, decreasing `totalWithdrawable[N]` by the same amount. This does not restore tokens and does not decrease `pot`.

**Recipient claims.** Once. Pays `pot` only, to the authorized payout, under the existing window and authorization rules. Sets `potState = claimed` and `pot = 0`; a second claim reverts. Does not pay `owed`. Ends the pot-redemption right of every unsold balance at every level, including donated. Does not end pool-0 for-sale: later reimbursements still buy those tokens.

**Recipient refuses after success, or the claim window elapses.** Sets `potState = released`. Reimbursement and donations stop. The pot is not given to the recipient, and it is not split by old claim shares. A holder settles, then burns their own unsold tokens at pool 0 or pool 1, and their donated tokens, and receives that face value from `pot`, capped at what `pot` still holds; `pot` decreases by the amount paid. Sold tokens are not in that balance; those holders use withdraw instead. The recognition receipt stays.

**Failure.** The existing receipt refund is the door. No purchase can have happened (reimbursement requires success), so every pool-0 balance is wholly unsold and `owed` is zero. Record each receipt's paid amount at purchase. Returning a receipt pays that amount and takes it from the caller's pool-0 balance first, then from their donated balance, never more in total than the receipt's amount, and burns those tokens. The order matters because a scout may have forgone (moved pool-0 tokens to donated) before the project failed; taking only from pool 0 would underflow.

The refund assumes the caller returning a receipt is the person who paid for it. That holds today: `PremintingERC1155` reverts holder-to-holder transfers except mints, burns, moves involving the owner, and moves involving an approved bridge (`hardhat/contracts/utils/PremintingERC1155.sol`). The factory approves only the project contract as a bridge and then renounces ownership (`hardhat/contracts/individual-projects/ProjectFactory.sol`), so receipts move only through the project's own purchase and refund paths. The implementation must keep that true and test it.

Both sides of the cap are the same number. A pool-1 purchase reverts when `unsoldSupply[0]` is zero. A forgo reverts when it asks for more than that holder's settled unsold pool-0 balance. Neither walks the other list.

## Pool 2 is postponed, not implied

The N-to-N+1 check is there so that raising `MAX_POOL_ID` is a small change, not a rewrite. It is not one line: pool 1 would need its own `P`, `owed`, and `totalWithdrawable`, already sized as arrays here, plus tests. Do not ship a pool factory, a loop, or an ERC-1155 token id per pool.

Opening pool N+1 later requires `unsoldSupply[N] == 0`. Equal supplies are the wrong test, because forgo makes pool 0 and pool 1 unequal on purpose. Two more problems must be solved first:

- **Rounding can leave a few units unsold forever.** The units added back to `unsoldSupply` mean pool N reaches zero only when someone buys exactly the remainder. That needs a rule for leftover crumbs that does not charge a payer more than their maximum. An explicit "buy everything left" option is one candidate.
- **Pool 1's own supply keeps growing.** Pool-1 tokens are minted while reimbursement continues, so the frozen-supply argument in [Why the arithmetic stays simple](#why-the-arithmetic-stays-simple) holds for pool 1 only if pool-1 purchases stop before pool 2 opens.

Pool C, if ever added, reimburses pool-B holders the same way pool B reimbursed scouts. There is still one pot. The latest unsold tokens are the only redemption of that pot. Earlier holders are already paid, or are owed a withdrawal. Nobody is paid more than they put in. There is still no choice of which pool to reimburse: only the earliest not-yet-full pool is for sale. That rule is what keeps a longer chain from becoming seniority or a market.

## Events and clients

Emit enough to reconstruct, without reading stale storage:

- scout purchase
- normal donation
- forgo
- pool purchase (buyer, pool id bought from, allocated amount, new `P`)
- holder settlement (holder, pool id, sold amount, **credited amount**, units added back to `unsoldSupply`)
- withdrawal
- pot claimed
- pot released
- token redemption (holder, pool id or donated, amount paid)

Reuse existing receipt events for the ERC-1155 itself.

SDK folds that assume claim shares, generations, or a `grossContributions` reclaim have to follow these events. A client can compute any holder's settled balance from the purchase events using the same `P` formula and rounding. The UI must not show a voided or sold claim as collectible. Copy does not need to explain pools.

Choices the UI offers follow the [Timeline](#timeline):

- **Before success:** scout, or donate normally.
- **After success, before the claim:** donating normally is the default (the money goes to the creator). Reimbursing is a clearly labeled alternative, worded like "pay back the early backers (doesn't go to the creator)."
- **After the claim:** only reimbursing is offered.
- **After release:** neither; holders redeem or withdraw.

## Tests that define done

Build a small off-chain **reference model** that computes each participant's exact entitlement with rational arithmetic. Compare the contract against it. The important property is each participant's entitlement, not only total cash conservation.

- A scout and a normal donor both get their own principal back if the recipient refuses or the window elapses, and the scout does not receive the donor's money.
- A partial reimbursement pays each scout only their pro-rata share, including a scout who has not yet interacted. A second scout cannot drain the new cash by acting first.
- **Settlement order does not matter:** two scouts of 101 each, a reimbursement of 101. Whichever withdraws first, each withdrawal is the same, and the sum never exceeds 101. Repeat with randomized orders in the fuzz test.
- **Two partial reimbursements with no holder action between them:** 100 unsold, Alice holds 10, purchases of 50 then 25. Alice settles to 7.5 sold (within one unit, rounded toward sold-less) and 2.5 unsold.
- **Full buyout:** a purchase of the whole supply sets `P` to zero; every holder settles to everything sold, and the total credited equals the amount bought.
- **Large single purchase:** a sole scout with `10^24` units; a reimbursement buys all but `100,000`. The scout settles to exactly `100,000` unsold (within one unit) and the rest withdrawable.
- **Smallest possible `P`:** drive `P` to its floor (one unit unsold out of `MAX_TOTAL`-scale holdings); settlement is still correct, and no step overflows or divides by zero.
- Forgo after a partial purchase settles the sold slice, converts only the unsold remainder, and does not let `unsoldSupply` go below what pool 1 has already bought.
- A fully reimbursed scout's redemption of the pot pays nothing. The pool-1 donor redeems that principal if the recipient never takes it, and gets nothing if the recipient does take it.
- The recipient cannot claim `owed` cash. A scout can still withdraw after the recipient claims.
- **Reimbursement after the claim** succeeds, pays scouts pro rata, and the resulting pool-1 tokens redeem nothing.
- Reimbursement after the pot is released reverts.
- A reimbursement never charges more than the payer's named maximum.
- **Success is final:** after success is noted, releasing and retaking channel control, or lengthening the veto window, neither un-succeeds the project nor allows a veto; scouting stays closed and failure refunds stay blocked. (The condition-level part is already implemented and tested in `ContentFunding.test.js`.)
- A scout purchase after success reverts. A normal donation after success but before the claim succeeds and goes to the pot.
- After the recipient claims, a normal donation and a second claim revert; a reimbursement and a forgo succeed.
- **Forgo, then failure:** a scout forgoes part of their tokens before the project fails; returning the receipt refunds the full paid amount, taken from pool 0 then donated, with no underflow.
- A receipt cannot be moved from one holder to another.
- **Rounding fuzz:** random scout amounts, donations, forgoes, purchases, and settlement orders, compared to the reference model:
  - the conservation statements hold after every step;
  - the `min` against `owed` never binds;
  - no withdrawal or redemption reverts;
  - any release shortfall is at most the count of rounded-up settlements.
- `totalWithdrawable[N]` always equals the sum of holders' pool-N withdrawable cash.
- A purchase or donation pushing totals above `MAX_TOTAL` reverts.
- Pool 2 cannot be minted.
- No function walks holders. A purchase with many holders is one transaction whose gas does not depend on holder count.
