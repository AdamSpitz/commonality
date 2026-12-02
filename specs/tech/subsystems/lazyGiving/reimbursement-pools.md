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

Precisely: a scout purchase reverts if success is recorded **or** the condition currently reports success. Reimbursement needs success recorded; the reimburse call records it first if the condition reports success. Reading the live answer for the scouting check means nobody can slip a scout purchase in after the threshold is met but before someone calls `noteSuccess`.

**The recipient claims once, and claiming ends fundraising for the creator.** A creator who claims the moment the project succeeds closes normal donations at that moment, giving up any overfunding. This is a deliberate trade, accepted here: the creator chooses when to stop raising. After the claim, the creator cannot receive more money through this project; only reimbursing scouts remains. More funding for the creator is a new project. The UI must say where the money goes before anyone pays.

**Success is final once noted.** Rules here read the assurance contract's own record of success, never the condition's live answer. The first time money moves because of success (`noteSuccess`, the claim, a reimbursement, a refusal), the contract records success permanently. That record is what closes scouting, opens reimbursement, and blocks failure refunds. If the condition implements `ISuccessLockable` (today, `CancellableCondition`), the contract locks it in the same transaction, so other readers (the content registry, the veto module) see the same final answer.

The lock is needed because some conditions can change their answer. A third-party content project's success depends on live channel state: the creator can release control and take it back, which starts a new veto window, and the factory owner can lengthen the window. Without the lock, success could flip back to "not yet," and a veto could then fail the project after its money had been claimed. Value-threshold and work-funding conditions cannot change once they succeed. An oracle condition is only as final as its oracle, and the record protects the contract either way.

Before success is noted, a third-party project can still be vetoed through a release and retake. No money has moved on success at that point, so this behaves like an ordinary veto. Anyone may call `noteSuccess` to make success final earlier.

## Unit and limits

One token equals one smallest unit of the payment token. Pool 0, pool 1, donated tokens, Pool A cash, and withdrawals all use that unit. There is no share price and no display-price multiplier in the contract. A price other than one payment-unit was rejected: nothing here is allowed to trade at another price, and a multiplier adds rounding without a new right.

Supported payment tokens: plain ERC-20s with any number of decimals and no transfer fees or rebasing (the existing assurance-contract assumption).

`MAX_TOTAL = 2^96`. Any purchase or donation that would push `pot`, or the total ever paid into the contract, above it reverts. That is about 79 billion whole tokens at 18 decimals, far above any real amount. It exists so the bounds in [Why the arithmetic stays simple](#why-the-arithmetic-stays-simple) are provable.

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

Per holder, pool 0:

- `shares` — face value scouted, reduced only by forgo (and by refund or redemption burns). Never re-rounded by settlement.
- `credited` — sale cash credited so far.
- withdrawable cash.

Per holder, pool 1:

- stored balance (nothing buys from pool 1 yet, so it never shrinks)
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
- In both cases add `allocated` to `owed[N]`, and mint the buyer's pool-(N+1) tokens.

All products use a full-precision multiply-then-divide (OpenZeppelin `Math.mulDiv` with the stated rounding), so nothing overflows and nothing is divided before it is multiplied.

### Pool-0 positions are shares, never re-rounded

Scouting closes at success and reimbursement starts after success, so no pool-0 position grows once `P[0]` starts to shrink. A holder's exact unsold balance is therefore always `shares × P[0] / SCALE`, where `shares` is what they scouted, reduced only by forgo. The contract stores `shares` and the cash credited so far; it never stores a rounded unsold balance.

```text
unsold(holder)        = floor(shares * P[0] / SCALE)            (view; what forgo and redemption may use)
entitledSold(holder)  = floor(shares * (SCALE − P[0]) / SCALE)
credit                = entitledSold(holder) − holder.credited  (never negative: P only falls)
holder.credited      += credit
owed[0] −= credit;  totalWithdrawable[0] += credit;  holder.withdrawable[0] += credit
```

Settlement runs on every action that touches the position (forgo, withdraw, a redemption, a receipt refund) before changing it. It never changes `unsoldSupply`: that number is maintained only by purchases and forgoes, and stays exact.

Alice holding 10 of 100 unsold tokens can sell only 1 when someone buys 10 pool-1 tokens. She cannot be the first in line to sell all 10. She cannot forgo the 1 that is already sold. She can forgo the other 9.

Pool-1 positions are plain stored balances. Nothing buys from pool 1 while pool 2 cannot exist, so they never shrink. Pool 2 would need pool 1 to adopt the share form, and pool-1 supply is not frozen (see [Pool 2 is postponed](#pool-2-is-postponed-not-implied)).

### Rounding direction

Every rounding step makes holders look as if they **sold slightly less**, never more: `P` rounds up, and both `unsold` and `entitledSold` round down. Consequences:

- **Reimbursement cash always covers every credit, in any order.** `P[0]` is never below the exact product of the sold fractions, so the total credited is at most the total bought. `owed[0]` therefore never goes below zero. Subtract it strictly: a revert there is a bug the tests must catch.
- **Settlement history does not matter.** A holder's credit depends only on the current `P[0]` and their `shares`, not on when or how often they settled, who settled first, or whether other holders ever acted. Settling after every reimbursement and settling once at the end give the same cash.
- **Fixed error per position.** Each position's cash differs from its exact rational entitlement by less than one unit, whatever the history. Splitting one contribution across `k` wallets can lose up to `k` units in total; that is unavoidable with integer cash and is not exploitable for gain.
- Any rounding leftover in `owed` after everyone has withdrawn stays in the contract as dust. There is no sweep in this pass.

### Why the arithmetic stays simple

`unsoldSupply[0]` changes only by whole purchases and forgoes, and a forgo only lowers it. For consecutive purchases `i`, `U_(i+1) <= U_i − allocated_i`, so the product of the sold fractions telescopes:

```text
P / SCALE  >=  (U_last − allocated_last) / U_first  >=  1 / MAX_TOTAL     whenever unsoldSupply[0] > 0
```

With `SCALE = 1e76` and `MAX_TOTAL = 2^96 ≈ 7.9e28`, `P` never falls below about `1.3e47`. Rounding `P` up by one moves any holder's exact balance by at most `shares / P ≤ MAX_TOTAL² / SCALE ≈ 6e-19` units per purchase, which cannot add up to one unit in any history gas allows. `P` fits in 256 bits, and `mulDiv` handles the intermediate products. Nobody can make `P` run out of digits, so there is no scale counter and no minimum `P`.

`MAX_TOTAL` is `2^96`, not `2^128`, because the per-purchase error bound is `MAX_TOTAL² / SCALE` and must stay far below one. `2^96` is about 79 billion whole tokens at 18 decimals.

This argument depends on the scout set being frozen before the first reimbursement. Reopening scouting after success would let positions grow after `P` has shrunk, which breaks both the share form and the bound, and would need a scale counter (as in Liquity's stability pool) back.

## Conservation

While the pot is open:

```text
pot  >= donatedSupply + unsoldSupply[0] + (pool-1 face value outstanding)
sum over pool-0 holders of unsold(holder) <= unsoldSupply[0]  (up to the negligible P rounding above)
sum of credits ever made to pool-0 holders <= sum of allocated ever bought from pool 0
totalWithdrawable[N] == sum over holders of their pool-N withdrawable cash
cash in the contract >= pot + owed[0] + totalWithdrawable[0] + owed[1] + totalWithdrawable[1]
```

`owed` and `totalWithdrawable` are two stages of the same money. Settlement moves cash from the first to the second, and a withdrawal removes it from the second. `owed[1]` and `totalWithdrawable[1]` stay zero while pool 2 cannot be created. Keep them in the identity so the next pool does not invent a second cash rule.

After the recipient claims, `pot` is zero and no balance redeems anything from it. Unsold pool-0 tokens are still for sale, so `unsoldSupply[0]` stays meaningful; pool-1 balances and `donatedSupply` no longer back anything. Cash in the contract is at least `owed[0] + totalWithdrawable[0]`.

**What rounding can and cannot do.** Rounding can leave dust in the contract. It cannot pay anyone more than they put in. It cannot make one scout's reimbursement depend on whether another scout withdrew first. It cannot make a reimbursement or withdrawal revert.

Subtractions from `owed`, `totalWithdrawable`, and `unsoldSupply` are strict. The only cap is a policy one: a redemption after release pays at most what `pot` still holds. By the bound above the cap should never bind; tests assert that it does not.

## Operations

**Scout purchase.** Before success only (and under the existing buying rules). Settles any existing pool-0 position first (a no-op, since nothing can have been bought yet), then adds to its `shares`. Increases `pot` and `unsoldSupply[0]`. `P[0]` is still `SCALE`, so shares equal face value. The recognition receipt is unchanged and still carries no claim.

**Normal donation.** Before success, and after success until the recipient claims, acceptance closes, or the claim window closes. Increases `pot` and that buyer's donated balance. Does not mint pool-0 tokens and does not pass through forgo. (Today's contracts let people keep paying in after a claim and let the recipient claim again. That ends here.)

**Forgo.** Pool 0 only. Allowed before success, after success, and after the recipient claims; reverts once the pot is released or the project has failed. Settle first. Convert the requested amount, up to `unsold(holder)`, from for-sale to donated: add `amount` to the donated balance and `donatedSupply`, remove `ceil(amount × SCALE / P[0])` shares (capped at the holder's shares), and decrease `unsoldSupply[0]` by `amount`. Removing shares rounded up keeps the holders' total at or below `unsoldSupply[0]`. Then reset the baseline: `credited = floor(newShares × (SCALE − P[0]) / SCALE)`, so the next settlement credits only sales after the forgo. Cash already credited stays withdrawable. Already-sold tokens and already-withdrawable cash stay. After the claim, the donated balance redeems nothing, so forgoing then simply means "stop paying me back": later reimbursements go to the other scouts. Forgo at pool 1 reverts: a reimburser abandoning a claim is a different right, not specified here.

**Reimburse.** After success, while `unsoldSupply[0] > 0`, and not after the pot has been released. **Allowed after the recipient claims**: that is the main retroactive case. The payer names a maximum, which is a hard maximum. The contract buys `allocated = min(maximum, unsoldSupply[0])` and charges exactly `allocated`. That is the only buyer, the only price, and the only allocation. The payer receives non-transferable pool-1 tokens of face value `allocated`. Their cash is `owed[0]`, not `pot`. Pool-1 tokens bought after the claim carry no pot redemption; the UI must present that purchase as a donation that reimburses scouts.

**Withdraw.** Settle the named pool, then pull that pool's withdrawable cash, sent to the holder, decreasing `totalWithdrawable[N]` by the same amount. This does not restore tokens and does not decrease `pot`.

**Recipient claims.** Once. Pays `pot` only, to the authorized payout, under the existing window and authorization rules. Sets `potState = claimed` and `pot = 0`; a second claim reverts. Does not pay `owed`. Ends the pot-redemption right of every unsold balance at every level, including donated. Does not end pool-0 for-sale: later reimbursements still buy those tokens.

**Recipient refuses after success, or the claim window elapses.** Sets `potState = released`. Reimbursement and donations stop. The pot is not given to the recipient, and it is not split by old claim shares. A holder settles, then burns their pool-0 shares (paying `unsold(holder)`), their pool-1 balance, and their donated tokens, and receives that face value from `pot`, capped at what `pot` still holds; `pot` decreases by the amount paid. Sold tokens are not in that balance; those holders use withdraw instead. The recognition receipt stays.

**Failure.** The existing receipt refund is the door. No purchase can have happened (reimbursement requires success), so `P[0] == SCALE`, every pool-0 position's shares equal its face value, and `owed` is zero. Record each receipt's paid amount at purchase. Returning a receipt pays that amount and takes it from the caller's pool-0 balance first, then from their donated balance, never more in total than the receipt's amount, and burns those tokens. The order matters because a scout may have forgone (moved pool-0 tokens to donated) before the project failed; taking only from pool 0 would underflow.

**Rights belong to the named buyer, not the payer.** A purchase charges `msg.sender` but mints receipts and positions to `buyer` (`AssuranceContracts.sol`, `ERC1155PrimaryMarket.sol`); the two differ for a sponsored purchase. Refund, reimbursement, and redemption rights all go to `buyer`. A sponsor who pays for someone else gives those rights away.

The refund assumes the caller returning a receipt is the buyer it was minted to. That holds today: `PremintingERC1155` reverts holder-to-holder transfers except mints, burns, moves involving the owner, and moves involving an approved bridge (`hardhat/contracts/utils/PremintingERC1155.sol`). The factory approves only the project contract as a bridge and then renounces ownership (`hardhat/contracts/individual-projects/ProjectFactory.sol`), so receipts move only through the project's own purchase and refund paths. The implementation must keep that true and test it.

Both sides of the cap are the same number. A pool-1 purchase reverts when `unsoldSupply[0]` is zero. A forgo reverts when it asks for more than that holder's settled unsold pool-0 balance. Neither walks the other list.

## Pool 2 is postponed, not implied

The N-to-N+1 check keeps the code shaped for a later pool. It does not make adding one cheap: pool 1 would need its own `P`, `owed`, and `totalWithdrawable`, already sized as arrays here, plus tests. Do not ship a pool factory, a loop, or an ERC-1155 token id per pool.

Opening pool N+1 later requires `unsoldSupply[N] == 0`. Equal supplies are the wrong test, because forgo makes pool 0 and pool 1 unequal on purpose. Two more problems must be solved first:

- **Pool 1 would have to become a share pool.** Pool-1 positions are plain balances today because nothing buys from them. Selling them lazily needs the same `shares`/`credited` form as pool 0.
- **Pool 1's own supply keeps growing.** Pool-1 tokens are minted while reimbursement continues. The share form and the precision bound in [Why the arithmetic stays simple](#why-the-arithmetic-stays-simple) both assume a frozen supply, so they hold for pool 1 only if pool-1 minting stops before pool 2 opens. Otherwise pool 1 needs a scale counter.

The accounting proof and lifecycle rules would need a fresh review, not just a constant change.

Pool C, if ever added, reimburses pool-B holders the same way pool B reimbursed scouts. There is still one pot. The latest unsold tokens are the only redemption of that pot. Earlier holders are already paid, or are owed a withdrawal. Nobody is paid more than they put in. There is still no choice of which pool to reimburse: only the earliest not-yet-full pool is for sale. That rule is what keeps a longer chain from becoming seniority or a market.

## Events and clients

Emit enough to reconstruct, without reading stale storage:

- scout purchase
- normal donation
- forgo
- pool purchase (buyer, pool id bought from, allocated amount, new `P`)
- holder settlement (holder, pool id, **credited amount**)
- withdrawal
- pot claimed
- pot released
- token redemption (holder, pool id or donated, amount paid)

Reuse existing receipt events for the ERC-1155 itself.

SDK folds that assume claim shares, generations, or a `grossContributions` reclaim have to follow these events. A client can compute any holder's settled balance and credit from the purchase and forgo events using the same `P` formula and rounding. The UI must not show a voided or sold claim as collectible. Copy does not need to explain pools.

Choices the UI offers follow the [Timeline](#timeline):

- **Before success:** scout, or donate normally.
- **After success, before the claim:** donating normally is the default (the money goes to the creator). Reimbursing is a clearly labeled alternative, worded like "pay back the early backers (doesn't go to the creator)."
- **After the claim:** only reimbursing is offered.
- **After release:** neither; holders redeem or withdraw.

## Tests that define done

Build a small off-chain **reference model** first, before replacing the contracts. It computes each participant's exact entitlement with rational arithmetic. Compare the contract against it. The important property is each participant's entitlement, not only total cash conservation.

- A scout and a normal donor both get their own principal back if the recipient refuses or the window elapses, and the scout does not receive the donor's money.
- A partial reimbursement pays each scout only their pro-rata share, including a scout who has not yet interacted. A second scout cannot drain the new cash by acting first.
- **Settlement order does not matter:** two scouts of 101 each, a reimbursement of 101. Whichever withdraws first, each withdrawal is the same, and the sum never exceeds 101. Repeat with randomized orders in the fuzz test.
- **Two partial reimbursements with no holder action between them:** 100 unsold, Alice holds 10, purchases of 50 then 25. Alice settles to 7.5 sold (within one unit, rounded toward sold-less) and 2.5 unsold.
- **Full buyout:** a purchase of the whole supply sets `P` to zero; every holder settles to everything sold, and the total credited equals the amount bought.
- **Large single purchase:** a sole scout with `10^24` units; a reimbursement buys all but `100,000`. The scout settles to exactly `100,000` unsold (within one unit) and the rest withdrawable.
- **Smallest possible `P`:** drive `P` to its floor (one unit unsold out of `MAX_TOTAL`-scale holdings); settlement is still correct, and no step overflows or divides by zero.
- **Two-holder rounding cycle (regression):** Alice and Bob scout 1 each; reimburse 1; both settle; reimburse 1; both settle. `unsoldSupply[0]` goes 2, 1, 1, 0, 0; each scout ends with exactly 1 withdrawable; `P` reaches 0 and does not shrink while holders still hold units.
- **Settlement history independence:** for the same purchases, settling after every reimbursement, settling once at the end, and never settling until withdraw give each holder identical cash.
- **Split wallets:** one contribution split across `k` wallets receives within `k` units of the same contribution in one wallet, never more.
- Forgo after a partial purchase settles the sold slice, converts only the unsold remainder, and does not let `unsoldSupply` go below what pool 1 has already bought.
- A fully reimbursed scout's redemption of the pot pays nothing. The pool-1 donor redeems that principal if the recipient never takes it, and gets nothing if the recipient does take it.
- The recipient cannot claim `owed` cash. A scout can still withdraw after the recipient claims.
- **Sponsored purchase:** when `msg.sender` pays for `buyer`, the refund, reimbursement, and redemption rights belong to `buyer`.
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
  - strict subtraction from `owed`, `totalWithdrawable`, and `unsoldSupply` never reverts;
  - no withdrawal or redemption reverts;
  - each holder's cash is within one unit below the reference model, never above;
  - the release cap at `pot` never binds.
- `totalWithdrawable[N]` always equals the sum of holders' pool-N withdrawable cash.
- A purchase or donation pushing totals above `MAX_TOTAL` reverts.
- Pool 2 cannot be minted.
- No function walks holders. A purchase with many holders is one transaction whose gas does not depend on holder count.
