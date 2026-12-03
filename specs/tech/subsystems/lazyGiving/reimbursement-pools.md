# Reimbursement pools

Status: implemented in source, not deployed by this change. Contracts, SDK folds/actions,
indexer event registration and UI use the retained-remainder accounting below
([ADR 0026](/specs/decisions/0026-preserve-fractional-reimbursement-through-forgo.md)).
Existing immutable deployments retain the [ADR 0013](/specs/decisions/0013-checkpointed-reimbursement-claim-tokens.md)
machine and are read through the legacy event/ABI path. Why pools:
[ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md). Legal posture unchanged:
[ADR 0003](/specs/decisions/0003-reimbursement-only-retroactive-funding.md).

When changing accounting, first run the [executable models](#executable-models), then compare the contracts against them. Do not reintroduce the old share price, claim-share ERC-20, or `grossContributions` reclaim beside it. The lazy sale needs one running product per pool (see [Lazy sale](#lazy-sale)); that is not the old generation retirement and must not be bolted onto it. Closing scouting bounds the product without an epoch or scale counter. Integer rounding still leaves explicitly bounded dust.

Lifecycle and full-forgo decisions: [ADR 0027](/specs/decisions/0027-terminal-failure-and-full-forgo.md). The retained-remainder accounting here replaces ADR 0025's original per-settlement rounding description. Settlement adds no new rounding loss; pool 2 requires fresh design, not just a constant change.

Payment guards and the retained token-precision policy: [ADR 0028](/specs/decisions/0028-reimbursement-payment-guards.md). Executable models cover exposure and claim-state guards; Solidity tests also cover timestamp expiry.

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

**Success is final once noted.** Success-dependent payouts and failure refunds use the assurance contract's own record; the scouting check additionally rejects a live successful condition as described above. `noteSuccess`, the claim, a reimbursement, or a refusal records success permanently. If the condition implements `ISuccessLockable` (today, `CancellableCondition`), the contract locks it in the same transaction, so other readers (the content registry, the veto module) see the same final answer.

The lock is needed because some conditions can change their answer. A third-party content project's success depends on live channel state. Its veto window starts the first time the creator takes control after that project exists; releasing and retaking control does not start a new window. The factory owner can still lengthen the window. Without the lock, success could flip back to "not yet," and a veto could then fail the project after its money had been claimed. Value-threshold and work-funding conditions cannot change once they succeed. An oracle condition is only as final as its oracle, and the record protects the contract either way.

Before success is noted, a third-party project can still be vetoed through a release and retake. No money has moved on success at that point, so this behaves like an ordinary veto. Anyone may call `noteSuccess` to make success final earlier.

**Failure is terminal.** Once the condition reports failure before recorded success, new purchases, normal donations, and success-dependent actions revert. An explicit `noteFailure` or the first receipt refund records permanent failure; later changes to the condition cannot revive the project. Only receipt refunds remain. A retry needs a new project. A passed deadline alone is not necessarily failure: use the condition's failure answer. Recorded success takes precedence over later live failure. These are target rules; the model represents the recording step with `fail()` and does not simulate live conditions.

**Claim-window expiry is effective without a recording transaction.** For an open pot with recorded success, the claim window closes at `succeededAt + unclaimedProceedsWindow`, including the exact closing timestamp. At or after that timestamp, claim, scout purchase, normal donation, reimbursement, and partial/full forgo revert even if stored `potState` is still open. Views and SDK folds report the pot as effectively released. Anyone may record release after expiry; redemption records it first when needed, emits the pot-release event once, then redeems. Recording release does not require recipient authorization or a live success answer once success is recorded. A reverting funding call need not persist the release transition. Expiry never releases a pot already claimed: post-claim reimbursement and forgo remain available. The window starts when success is recorded, not from an inferred historical condition-success timestamp. Condition failure and the claim window are separate lifecycle rules.

## Unit and limits

One token equals one smallest unit of the payment token. Pool 0, pool 1, donated tokens, Pool A cash, and withdrawals all use that unit. There is no share price and no display-price multiplier in the contract. A price other than one payment-unit was rejected: nothing here is allowed to trade at another price, and a multiplier adds rounding without a new right.

Supported payment tokens: plain ERC-20s with any number of decimals and no transfer fees or rebasing (the existing assurance-contract assumption).

The contract imposes no minimum decimal count. Dust bounds are in smallest payment units; for a zero-decimal token, one unit is a whole token. Product token selection is a separate policy, and clients must disclose potentially material rounding losses for supported low-decimal tokens. Decimal count alone does not establish the economic value of a smallest unit. This design does not introduce a token allowlist or a dust sweep.

`MAX_TOTAL = 2^96`. Any purchase or donation that would push `pot`, or the total ever paid into the contract, above it reverts. That is about 79 billion whole tokens at 18 decimals, far above any real amount. It exists so the bounds in [Why the arithmetic stays simple](#why-the-arithmetic-stays-simple) are provable.

## What is stored

One assurance contract. Internal balances, not an ERC-20 and not an ERC-1155 id per pool. `balanceOf` on a token standard would be stale until that holder interacts, which is the lie this design is getting rid of. View functions return settled (computed) balances.

Globals, updated in the same transaction as the money:

- `pot` — face value not yet paid out of the pot. While open, the amount the recipient may claim. Zero after the claim. After release, the amount not yet redeemed.
- `potState` — open, claimed, or released.
- `failureRecorded` — permanent failure, mutually exclusive with recorded success; all condition-dependent entry points check it before consulting live conditions.
- `unsoldSupply[poolId]` — for-sale face value not yet bought by the next pool.
- `totalShares[0]` — aggregate stored scout shares, maintained on scouting, partial/full forgo, receipt refunds, and redemption burns. Together with `P[0]`, this lets clients identify when no scout has future exposure.
- `donatedSupply`
- `P[poolId]` — the running product of `(1 − fraction sold)` over every purchase from that pool, scaled by `SCALE` (start at `SCALE`). Zero once the whole supply has been bought.
- `owed[poolId]` — cash paid in by purchases from that pool and not yet credited to any holder.
- `totalWithdrawable[poolId]` — cash credited to holders of that pool by settlement and not yet pulled.

Per holder, pool 0:

- `shares` — original-unit weight, initially the face value scouted, reduced only by forgo (and by refund or redemption burns). Never re-rounded by settlement. After reimbursement starts, one share is not one unsold payment unit.
- `checkpoint` — the product at the last settlement (initially `SCALE`).
- `remainder` — fractional sale cash retained in numerator units, from 0 through `SCALE − 1` (initially zero).
- `credited` — lifetime whole-unit sale cash credited so far; never reset on forgo or redemption. This is an audit total, not a subtraction baseline.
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

Scouting closes at success and reimbursement starts after success, so no pool-0 position grows once `P[0]` starts to shrink. The candidate's unrounded unsold balance is `shares × P[0] / SCALE`; its exact rational economic entitlement is computed separately by the reference model. Preserve fractional earned cash across all settlements and forgoes:

```text
unsold(holder)        = floor(shares * P[0] / SCALE)            (view; what forgo and redemption may use)
delta                 = checkpoint − P[0]
quotient              = floor(shares * delta / SCALE)          (full-precision mulDiv)
fraction              = mulmod(shares, delta, SCALE)
carry                 = remainder + fraction                  (< 2 * SCALE; fits uint256)
credit                = quotient + floor(carry / SCALE)
remainder             = carry % SCALE
checkpoint            = P[0]
holder.credited      += credit
owed[0] −= credit;  totalWithdrawable[0] += credit;  holder.withdrawable[0] += credit
```

Settlement runs on every action that touches the position (forgo, withdraw, a redemption, a receipt refund) before changing it. It never changes `unsoldSupply`. During reimbursement, that number is an integer sale budget maintained by purchases and forgoes, not the sum of rounded holder views. Refund burns also decrease it before success; after release it is no longer a live sale budget.

Alice holding 10 of 100 unsold tokens can sell only 1 when someone buys 10 pool-1 tokens. She cannot be the first in line to sell all 10. She cannot forgo the 1 that is already sold. She can forgo the other 9.

Pool-1 positions are plain stored balances. Nothing buys from pool 1 while pool 2 cannot exist, so they never shrink. Pool 2 would need pool 1 to adopt the share form, and pool-1 supply is not frozen (see [Pool 2 is postponed](#pool-2-is-postponed-not-implied)).

### Rounding direction

Product rounding delays earned reimbursement; rounding up shares removed on forgo surrenders a small extra part of future exposure. Neither operation increases earned cash above the exact rational model for the same purchases and forgo amounts. Consequences:

- **Reimbursement cash always covers every credit, in any order.** Fractional cash is retained, not reset into a new floored baseline. Aggregate earned cash never exceeds aggregate purchases (proof below). Subtract `owed[0]` strictly: a revert there is a bug the tests must catch.
- **Settlement history does not matter.** For fixed purchases and forgoes, changing settlement or withdrawal timing does not change total credited cash. The remainder preserves fractions across checkpoints. This does not promise independence from the timing or number of forgoes.
- **Error includes forgo count.** Let `F` be this position's count of exposure-reducing partial or full forgoes, `B` the number of positive reimbursement purchases, and `M = MAX_TOTAL`. Compared with the exact rational model for the same legal history, its cumulative whole cash credit is never larger and trails by less than `F + 1 + B*M/SCALE` units. The final term is at most `M²/SCALE < 6.3e-19`. Each forgo can surrender less than one additional unsold payment unit; settlement itself adds no new error. Without forgo, splitting a contribution among `k` wallets cannot increase reimbursement and loses at most `k` whole units relative to one wallet. Forgo histories require the additional per-forgo bound.
- **Tiny arithmetic error can change an integer payout by one.** Scout 3 and reimburse 1: `P = ceil(2*SCALE/3)` makes the integer credit zero while the exact rational credit is one. A strict error bound below one unit was false.
- Any rounding leftover in `owed` after everyone has withdrawn stays in the contract as dust. There is no sweep in this pass.

### Why the arithmetic stays simple

`unsoldSupply[0]` changes only by whole purchases and forgoes, and a forgo only lowers it. For consecutive purchases `i`, `U_(i+1) <= U_i − allocated_i`, so the product of the sold fractions telescopes:

```text
P / SCALE  >=  (U_last − allocated_last) / U_first  >=  1 / MAX_TOTAL     whenever unsoldSupply[0] > 0
```

With `SCALE = 1e76` and `MAX_TOTAL = 2^96 ≈ 7.9e28`, `P` never falls below about `1.3e47`. Each rounded product update introduces less than one product unit of error. Its effect on a holder's unrounded balance is at most `shares/SCALE <= M/SCALE`; subsequent sale fractions are at most one and do not amplify it. Each purchase charges at least one payment unit and the lifetime paid-in cap is `M`, so `B <= M`. The cumulative product error per holder, and for all holders together, is at most `B*M/SCALE <= M²/SCALE < 6.3e-19` payment units. This is a bound over the whole allowed history, independent of gas. `P` fits in 256 bits; use `mulDiv` and `mulmod` for intermediate products. No scale counter or minimum `P` is needed.

`MAX_TOTAL` is `2^96`, not `2^128`, to keep the cumulative error bound `MAX_TOTAL² / SCALE` far below one. `2^96` is about 79 billion whole tokens at 18 decimals.

For a forgo of `a`, remove `ceil(a*SCALE/P)` shares after settlement. The resulting reduction in unrounded unsold value is `a + e`, where `0 <= e < P/SCALE <= 1`. Against the eager rational model, a holder's earned-cash shortfall stays nonnegative: a later purchase multiplies the existing shortfall by its remaining fraction and adds a nonnegative part of the previously surrendered exposure, plus nonnegative product error. Thus fractional shortfall is at most `F + B*M/SCALE`; flooring cumulative earned cash contributes less than one further unit.

For aggregate solvency, let `X` be all unrounded unsold balances, `E` all extra exposure surrendered by share rounding on forgo, `T` all earned cash including fractional remainders, and `A` all allocated purchases. Before redemption burns, accounting gives `A − T = E + X − U`, initially zero. A forgo leaves this difference unchanged. A purchase with remaining fraction `r` transforms it into `r*(A − T) + (1 − r)*E + epsilon`, with `epsilon >= 0` from rounding the product up. Hence `T <= A`, and whole credits cannot exceed purchases. Separately `X − U <= B*M/SCALE < 1`: forgo only decreases that difference, and purchases contract it before adding product error. Since `U` is integer, `sum(floor(holder unsold)) <= floor(X) <= U`. This proves pot coverage without treating a tiny fractional excess as an allowed integer deficit.

This argument depends on the scout set being frozen before the first reimbursement. Reopening scouting after success would let positions grow after `P` has shrunk, which breaks both the share form and the bound, and would need a scale counter (as in Liquity's stability pool) back.

Full forgo converts the floored unsold value to donated balance and burns every remaining share. It surrenders less than one extra unsold unit, so it also counts in `F`. A repeated call with no exposure is a no-op and adds no error.

## Conservation

While the pot is open:

```text
pot  >= donatedSupply + unsoldSupply[0] + (pool-1 face value outstanding)
sum over pool-0 holders of unsold(holder) <= unsoldSupply[0]
sum of credits ever made to pool-0 holders <= sum of allocated ever bought from pool 0
totalWithdrawable[N] == sum over holders of their pool-N withdrawable cash
cash in the contract >= pot + owed[0] + totalWithdrawable[0] + owed[1] + totalWithdrawable[1]
```

`owed` and `totalWithdrawable` are two stages of the same money. Settlement moves cash from the first to the second, and a withdrawal removes it from the second. `owed[1]` and `totalWithdrawable[1]` stay zero while pool 2 cannot be created. Keep them in the identity so the next pool does not invent a second cash rule.

After the recipient claims, `pot` is zero and no balance redeems anything from it. Unsold pool-0 tokens are still for sale, so `unsoldSupply[0]` stays meaningful; pool-1 balances and `donatedSupply` no longer back anything. Cash in the contract is at least `owed[0] + totalWithdrawable[0]`.

**What rounding can and cannot do.** Rounding can leave dust in the contract. It cannot pay anyone more than they put in. It cannot make one scout's reimbursement depend on whether another scout withdrew first. It cannot make a reimbursement or withdrawal revert.

Subtractions from `owed`, `totalWithdrawable`, `unsoldSupply`, and redemption `pot` are strict. A redemption after release reverts if its full face value exceeds `pot`, preserving the entire claim rather than silently underpaying it. By the bound above this guard should never bind; tests assert that it does not on valid histories and inject a backing fault to verify rollback.

### Aggregate dust

At the end of reimbursement (full buyout or release), let `H` be the number of scout positions and `F_total` the number of exposure-reducing partial or full forgoes. Total extra exposure surrendered is `E < F_total` payment units when `F_total > 0`, and zero otherwise. Let `epsilon <= B*M/SCALE < 6.3e-19`.

After every scout settles and withdraws, reimbursement cash left in `owed[0]` is less than `F_total + H + epsilon` for `H > 0`. This follows from `A − T = E + X − U`, `X − U <= epsilon`, and less than one unit of fractional earned cash per holder. At full buyout without forgo this dust is exactly zero. After release and all pot redemptions, pot dust is less than `F_total + H`: `U − X <= E`, and flooring remaining balances loses less than one unit per holder. Evaluate these identities at closure before redemption burns remove exposure. If there were no scouts, both forms of dust are zero.

These are smallest payment-token units, not whole tokens. Low-decimal tokens can therefore have noticeable dust across many holders or forgoes. There is no sweep. Full forgo can leave a positive integer sale budget after every share has been burned; purchases against that residual budget would become dust. The contract rejects reimbursement when `totalShares[0] == 0` or `P[0] == 0`, before charging the payer. Clients suppress it as well. The residual integer sale budget remains recorded for accounting; it is not zeroed or redistributed. This guard also protects a pending reimbursement when the last scout forgoes before it executes. Nonzero exposure does not guarantee an immediate whole-unit credit: the existing rounding bounds still apply.

## Operations

**Scout purchase.** Before success only (and under the existing buying rules). Settles any existing pool-0 position first (a no-op, since nothing can have been bought yet), then adds to its `shares`. Increases `pot` and `unsoldSupply[0]`. `P[0]` is still `SCALE`, so shares equal face value. The recognition receipt is unchanged and still carries no claim.

**Normal donation.** Before success, and after success until the recipient claims, acceptance closes, or the claim window closes. Increases `pot` and that buyer's donated balance. Does not mint pool-0 tokens and does not pass through forgo. Legacy deployments allowed contributions and repeat claims after a first claim; pool markets close those paths.

**Forgo.** Pool 0 only. Allowed before success, after success, and after the recipient claims; reverts once the pot is released or the project has failed. Require a positive `amount <= unsold(holder)` and settle first. Add `amount` to the donated balance and `donatedSupply`, remove `ceil(amount × SCALE / P[0])` shares, and decrease `unsoldSupply[0]` by `amount`. The amount check proves that share removal cannot exceed the holder's shares; use strict subtraction. Preserve `remainder`, `checkpoint`, lifetime `credited`, and withdrawable cash. Do not reset a floored credit baseline. Rounding up share removal can surrender less than one extra unsold payment unit per call, which may become cash dust on later reimbursement. After the claim, forgoing means "stop paying me back": the donated balance redeems nothing. Forgo at pool 1 reverts; that right is not specified here.

**Forgo all.** Pool 0 only, under the same lifecycle rules as partial forgo. Settle first; let `amount = unsold(holder)`. Convert that amount to donated balance and subtract it strictly from `unsoldSupply[0]`, then burn all remaining shares and decrease `totalShares[0]` accordingly. Preserve fractional earned remainder, lifetime credited cash, and withdrawable cash; set checkpoint to current `P[0]`. This also works when the displayed unsold amount is zero but shares retain fractional exposure. It never divides by `P[0]`. Repeating it pays and converts nothing. No future reimbursement can accrue from the burned shares, but already-earned fractions remain recorded. Before success, a later scout purchase may create new exposure. With no future shares, a sub-unit earned remainder cannot itself become withdrawable. Partial forgo retains its existing amount-based semantics and can leave fractional exposure; the UI's “stop paying me back” action uses full forgo.

**Reimburse.** After success, while `unsoldSupply[0] > 0`, and not after the pot has been released. **Allowed after the recipient claims**: that is the main retroactive case. The payer names a maximum, which is a hard maximum. The contract buys `allocated = min(maximum, unsoldSupply[0])` and charges exactly `allocated`. That is the only buyer, the only price, and the only allocation. The payer receives non-transferable pool-1 tokens of face value `allocated`. Their cash is `owed[0]`, not `pot`. Pool-1 tokens bought after the claim carry no pot redemption; the UI must present that purchase as a donation that reimburses scouts.

Require `totalShares[0] > 0` and `P[0] > 0`. The payer also supplies `requirePotOpen`: if true, execution requires the pot still to be open and its claim window unexpired. If false, reimbursement may execute before or after a claim, but never after effective release. SDK and UI default to true before the claim. After the claim, they explain that reimbursement is an irrevocable donation and submit false only with that intent; callers can also explicitly choose false before the claim. There is no automatic retry with false when the guard rejects a payment. A creator claim ordered ahead of a protected reimbursement therefore causes a revert without charging the payer, rather than silently removing the payment's conditional redemption right. The contract checks these guards before token transfer; a sponsored purchase still uses the payer's guard and assigns rights to `buyer`.

**Withdraw.** Settle the named pool, then pull that pool's withdrawable cash, sent to the holder, decreasing `totalWithdrawable[N]` by the same amount. This does not restore tokens and does not decrease `pot`.

**Recipient claims.** Once. Pays `pot` only, to the authorized payout, under the existing window and authorization rules. Sets `potState = claimed` and `pot = 0`; a second claim reverts. Does not pay `owed`. Ends the pot-redemption right of every unsold balance at every level, including donated. Does not end pool-0 for-sale: later reimbursements still buy those tokens.

**Recipient refuses after success, or the claim window elapses.** Sets `potState = released`. Reimbursement and donations stop. A holder settles, then burns their pool-0 shares (paying `unsold(holder)`), their pool-1 balance, and their donated tokens, and receives that face value from `pot`; `pot` decreases by the amount paid. Insufficient `pot` reverts the entire transaction, including settlement and burns. Set pool-0 `shares = 0` and `checkpoint = P[0]`; retain lifetime `credited`, withdrawable cash, and the sub-unit remainder. With no shares and no future minting, that remainder can never produce another credit. Repeated redemption pays zero; withdrawal after redemption still pays previously credited cash. The recognition receipt stays.

**Failure.** The existing receipt refund is the door. No purchase can have happened (reimbursement requires success), so `P[0] == SCALE`, every pool-0 position's shares equal its face value, and `owed` is zero. Receipt prices are immutable per token id (`setPricesERC1155` rejects overwrites). Refund value is the sum of those stored unit prices times the quantities returned, using the existing `erc1155TotalCost` path. Repeated purchases of the same id therefore have the same refund unit value; partial refunds burn only the returned quantities. No per-purchase price-history ledger is needed. Preserve price immutability and test mixed ids, repeated purchases, partial returns, and attempts to refund a burned quantity. Returning a receipt pays that amount and takes it from the caller's pool-0 balance first, then from their donated balance, never more in total than the receipt's amount, and burns those tokens. The order matters because a scout may have forgone (moved pool-0 tokens to donated) before the project failed; taking only from pool 0 would underflow.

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

### Integration contract

Early refusal remains supported: an authorized recipient refusing before recorded
success closes acceptance permanently and enables receipt refunds immediately,
without waiting for live condition failure. If the condition already succeeds,
refusal records success and releases the pot instead. Early refusal records
terminal failure; it cannot subsequently become a successful project.

All concrete assurance markets use the same one-claim lifecycle, including
prospective-content rounds and direct markets. Identity-held projects retain
their configured immutable claim window and payout authorization/waiting period.
Direct markets use a fixed 365-day window from recorded success. The base owns
success time, failure, pot state, and expiry; identity-specific subclasses only
resolve and authorize payout. No subclass may pay the raw ERC-20 balance.

Delegated notes retain partial reimbursement withdrawals to their custody address.
Each scout receipt note owns original-unit shares equal to its purchase cost;
notes can only be created before scouting closes. With no custody-level forgo,
its cumulative earned reimbursement before any split is `floor(contribution * (SCALE-P) / SCALE)`.
Track withdrawals per note; never reuse the old global contribution-ratio formula
for a pool market. Before splitting, settle the note with a product checkpoint and
retained remainder. Partition its shares, whole unwithdrawn credit and remainder;
the source retains division residuals. Partitioning lifetime withdrawals alone is
unsound: a rounded withdrawal can otherwise be claimed again after a split.
Released-pot recovery burns that note's original shares,
pays `floor(contribution * P / SCALE)` into a new settlement-token note, and retains
its already-earned reimbursement exit. Receipt recognition remains intact.
Each note's flooring can leave additional bounded custody dust; it must never
increase another note's entitlement. Legacy markets retain their legacy adapter.
An immutable, per-deployment `PoolNoteAccounting` companion holds this note ledger
and no funds. Only its notes contract may mutate the ledger. Its storage-free
refund/payment routines execute by delegatecall inside the guarded notes facade;
they check the immutable custody address and never access accounting storage in
that context. There is no configurable delegatecall target or upgrade mechanism.

New deployments expose `reimbursementAccountingVersion() == 2`. SDK actions and
folds distinguish this capability/event family from legacy projects. Old immutable
projects remain readable and their refund/reclaim/withdraw paths stay usable.
The compatibility view `outstandingReimbursementTotal()` reports available future
reimbursement (zero after release/failure or when no scout exposure remains).
Use `unsoldSupply(0)` for the raw residual budget; funding boards must not solicit
payments against that dust.
Deploy new factories alongside old factories; never reinterpret old logs as pool
events. A local reset is permitted but is not the deployment migration strategy.
Keep old and new factory/notes addresses and their start blocks in the deployment
manifest consumed by the indexer. Pool markets require the new notes deployment:
do not authorize pool factories on immutable legacy notes whose reimbursement
adapter only understands global contribution ratios. Existing notes and projects
keep their own exits; moving funds to the new custody deployment is an explicit
withdraw/redeposit, not an automatic migration of delegation chains.

Pool events use distinct names (`PoolInitialized`, `PoolScoutPurchased`, `PoolNormalDonation`,
`PoolPurchased`, `PoolForgone`, `PoolSettled`, `PoolWithdrawal`, `PoolClaimed`,
`PoolReleased`, `PoolFailureRecorded`, `PoolReceiptRefund`, `PoolRedeemed`). Every
position mutation includes its holder and updated shares/balance, or the exact
delta needed to reconstruct it; full forgo includes shares burned even at zero
whole conversion. Receipt refunds identify scout and donated amounts burned.
Redemptions identify the position kind and shares burned, separately from cash
paid. Settlement events include whole cash credited and retained remainder.
`SuccessNoted` supplies the success timestamp. These events supplement receipt
events, which continue to describe recognition rather than reimbursement rights.

Emit enough to reconstruct, without reading stale storage:

- scout purchase
- normal donation
- forgo (partial or full, holder, whole amount converted, shares burned, remaining holder shares)
- pool purchase (buyer, pool id bought from, allocated amount, new `P`)
- holder settlement (holder, pool id, **credited amount**)
- withdrawal
- pot claimed
- pot released
- failure recorded
- token redemption (holder, pool id or donated, amount paid)

Reuse existing receipt events for the ERC-1155 itself.

Success recording must also expose `succeededAt` (reuse the existing `SuccessNoted` event) so clients can derive effective release at the claim-window boundary without waiting for a release event. Publish the window through the contract's immutable configuration. Event folds must retain computed effective state separately from the last stored transition and must refresh time-dependent state as the chain timestamp advances.

SDK folds that assume claim shares, generations, or a `grossContributions` reclaim have to follow these events. A client can compute any holder's settled balance and credit from the purchase and forgo events using the same `P` formula and rounding. The UI must not show a voided or sold claim as collectible. Copy does not need to explain pools. Full-forgo events must include the shares burned even when the whole amount converted is zero; clients cannot reconstruct the exposure change from the whole amount alone.

Before claiming, show the recipient: “Taking these funds closes donations to you for this project; later payments can only reimburse scouts.” Automated claim paths must respect that same consequence.

Choices the UI offers follow the [Timeline](#timeline):

- **Before success:** scout, or donate normally.
- **After success, before the claim:** donating normally is the default (the money goes to the creator). Reimbursing is a clearly labeled alternative, worded like "pay back the early backers (doesn't go to the creator)."
- **After the claim:** only reimbursing is offered.
- **After release:** neither; holders redeem or withdraw.

## Tests that define done

### Executable models

Run `npx hardhat test --no-compile test/ReimbursementPoolsModel.test.js` from `hardhat/`. These tests also run in the ordinary Hardhat suite. [The model module](/hardhat/test/helpers/reimbursementPoolsModel.js) provides an eager exact-rational economic oracle and an independent lazy integer candidate. [The tests](/hardhat/test/ReimbursementPoolsModel.test.js) preserve the rejected baseline counterexample, check the replacement's bounds, and replay deterministic randomized histories with invariants after every step. Model holders may be iterated for verification; the candidate's purchase and settlement algorithms do not iterate them.

The harness models accounting, explicit success, claim/release/failure, and aggregate receipt-value refunds. It does not model live conditions, claim-window timing, ERC-20 calls, ERC-1155 transfer authorization, events, or gas. Those are covered separately by [Solidity pool tests](/hardhat/test/ReimbursementPools.test.js), the existing assurance/content/security suites, and delegated-note tests. The pool tests compare actual contracts against both models and replay contract logs through the SDK, including effective expiry without a release event.

Compare the eventual contract against the economic oracle and integer candidate. The important property is each participant's entitlement, not only total cash conservation.

- A scout and a normal donor both get their own principal back if the recipient refuses or the window elapses, and the scout does not receive the donor's money.
- A partial reimbursement pays each scout only their pro-rata share, including a scout who has not yet interacted. A second scout cannot drain the new cash by acting first.
- **Settlement order does not matter:** two scouts of 101 each, a reimbursement of 101. Whichever withdraws first, each withdrawal is the same, and the sum never exceeds 101. Repeat with randomized orders in the fuzz test.
- **Two partial reimbursements with no holder action between them:** 100 unsold, Alice holds 10, purchases of 50 then 25. Alice settles to 7.5 sold (within one unit, rounded toward sold-less) and 2.5 unsold.
- **Full buyout:** a purchase of the whole supply sets `P` to zero. Without forgo, every original scout is fully reimbursed and total credited equals total bought. With forgo, retain fractional history and permit only the bounded dust caused by rounded share removal; equality is no longer guaranteed.
- **Large single purchase:** a sole scout with `10^24` units; a reimbursement buys all but `100,000`. The scout settles to exactly `100,000` unsold (within one unit) and the rest withdrawable.
- **Smallest possible `P`:** drive `P` to its floor (one unit unsold out of `MAX_TOTAL`-scale holdings); settlement is still correct, and no step overflows or divides by zero.
- **Two-holder rounding cycle (regression):** Alice and Bob scout 1 each; reimburse 1; both settle; reimburse 1; both settle. `unsoldSupply[0]` goes 2, 1, 1, 0, 0; each scout ends with exactly 1 withdrawable; `P` reaches 0 and does not shrink while holders still hold units.
- **Settlement history independence:** for the same purchases, settling after every reimbursement, settling once at the end, and never settling until withdraw give each holder identical cash.
- **Split wallets:** without forgo, one contribution split across `k` wallets receives within `k` units of the same contribution in one wallet, never more.
- **Forgo baseline regression:** scouts 12, 20, 4; reimburse 9; holder 2 forgoes 3; holder 0 forgoes 4; holder 1 forgoes 1; reimburse 3; holder 1 forgoes 10; holder 0 forgoes 2; reimburse 1. The rejected baseline-reset formula promises 14 from 13 paid. The retained-remainder candidate must stay funded in every withdrawal order.
- Forgo after a partial purchase settles the sold slice, preserves fractional cash already earned, and strictly subtracts only its amount from the remaining sale budget. Positive forgo after full buyout reverts before dividing by zero.
- **Redemption order:** redeem then withdraw, and withdraw then redeem, pay the same total; repeated calls neither revert from a stale baseline nor pay twice.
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
  - each holder's cash is never above the exact rational reference and obeys the `F + 1 + B*M/SCALE` shortfall bound;
  - the strict redemption backing guard at `pot` never binds on valid histories.
- `totalWithdrawable[N]` always equals the sum of holders' pool-N withdrawable cash.
- A purchase or donation pushing totals above `MAX_TOTAL` reverts.
- A pending reimbursement reverts without charging or changing accounting if the last scout fully forgoes first, even when the integer sale budget remains positive. Exercise the same contract guard through direct calls, independently of UI suppression.
- A creator claim ordered before a reimbursement with `requirePotOpen = true` causes a revert without charging. Explicit false allows reimbursement before or after claim, but never after release; SDK/UI defaults protect pre-claim payments and never automatically weaken the guard on retry.
- At the exact claim-window closing timestamp and afterward, with release still unrecorded, claim, scouting, normal donation, reimbursement (with either guard value), and partial/full forgo revert. Permissionless release and redemption can record release once; redemption remains available. Repeat after stored release, and verify an already-claimed pot remains eligible for reimbursement and forgo after the original window expires.
- Replay contract events through SDK folds and compare reconstructed balances with contract views and the integer model. Include zero-amount full forgo, partial receipt refunds, redemption before withdrawal, sponsored purchases, and claim-state-guard reverts. Check effective expiry using chain timestamps before any release event, and retained receipt events plus position events for every balance-changing path.
- Failure is terminal: after `noteFailure` or the first refund, changing the condition cannot reopen scouting, donations, success, or claims. Live failure blocks those operations before recording as well; recorded success still takes precedence.
- Full forgo removes fractional exposure before and after the claim, preserves earned fractions, supports zero displayed unsold value, and is idempotent. Before success, a later failure still refunds the full receipt value. Check aggregate dust bounds and total-share tracking with randomized full-forgo histories.
- Pool 2 cannot be minted.
- No function walks holders. A purchase with many holders is one transaction whose gas does not depend on holder count.
