# Reimbursement pools

Status: accepted design, not yet implemented. The contracts still use the [ADR 0013](/specs/decisions/0013-checkpointed-reimbursement-claim-tokens.md) claim-share machine. This page is the target. Why: [ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md). Legal posture that this does not change: [ADR 0003](/specs/decisions/0003-reimbursement-only-retroactive-funding.md).

A fresh implementation session should replace the accounting to match this page. Do not preserve the old share price, claim generations, or `grossContributions` reclaim beside it.

## Vocabulary

- **Pool A (pool 0).** The project's pot. Scouts pay into it and receive for-sale tokens. The recipient may later take this cash. Later pools never add cash to it.
- **Pool B (pool 1).** The reimbursement pool. A later donor pays face value and receives pool-1 tokens. That payment is owed to pool-0 holders, pro rata. It is not a second pot the recipient can take.
- **Donated tokens.** A pool-0 forgo, or a normal donation. Not a pool. Pool B cannot buy them. They still redeem Pool A if the recipient never takes it.
- **Unsold.** Tokens the next pool has not bought. Only unsold tokens redeem Pool A.
- **Owed withdrawal.** Cash a holder may pull because the next pool bought their tokens. This is not a redemption of Pool A.

User-facing words stay "fund as a scout," "donate normally," "reimburse," and "take your money back if the recipient never does." Do not put pool ids in the UI.

## Unit

One token equals one smallest unit of the payment token. Pool 0, pool 1, donated tokens, Pool A cash, and withdrawals all use that unit. There is no share price and no display-price multiplier in the contract. A price other than one payment-unit was rejected: nothing here is allowed to trade at another price, and a multiplier adds rounding without a new right.

## What is stored

One assurance contract. Internal balances, not an ERC-20 and not an ERC-1155 id per pool. `balanceOf` on a token standard would be stale until that holder interacts, which is the lie this design is getting rid of.

Globals, updated in the same transaction as the money:

- `pot` — face value the recipient may claim.
- `unsoldSupply[poolId]` — for-sale face value not yet bought by the next pool.
- `donatedSupply`
- `soldPerToken[poolId]` — how much of each previously outstanding token at that level has been bought. Increases only when the next pool buys.
- `owed[poolId]` — withdrawal liability created by those purchases.

Per holder:

- stored balance and sold-checkpoint at each pool id they have touched
- donated balance
- withdrawable cash

`MAX_POOL_ID` is 1. Minting pool 2 reverts. The sale rule must still be written as "pool N sells only to pool N+1," not as a hardcoded 0-to-1 check. Do not loop over pool ids. Settle the pool id named by the call.

Positions are `(holder, poolId)`. There is no transfer function, and no checkpoint-ready transfer hook. Holder-to-holder movement stays forbidden by ADR 0003. The hook in the old claim token was a seam this design does not copy.

## Conservation

Until the recipient takes the pot:

```text
pot = unsoldSupply[0] + unsoldSupply[1] + donatedSupply
cash in the contract = pot + owed[0] + owed[1]
```

`owed[1]` stays zero while pool 2 cannot be created. Keep it in the identity so the next pool does not invent a second cash rule.

After the recipient takes the pot, `pot` is zero and every unsold token is void. Cash left in the contract equals the unpaid withdrawals. Those withdrawals still pay. Token redemption pays nothing.

Rounding: a purchase allocates pro rata by flooring each holder's settled sale. Any wei of the payment that the floors do not allocate is returned to the buyer in that transaction. Mint pool-1 tokens only for the allocated amount. Decrease `unsoldSupply` only by that amount. Do not keep a dust bucket and do not open a new generation to hide it.

## Lazy sale

A pool-1 purchase does not visit holders. It increases `soldPerToken[0]` by `allocated * SCALE / unsoldSupply[0]` before decreasing that supply, credits `owed[0]`, and mints the buyer's pool-1 tokens with a checkpoint at the current `soldPerToken[1]`.

A pool-0 holder settles on their next action. Their sold amount is `storedBalance * (soldPerToken[0] - checkpoint) / SCALE`, floored. That amount leaves their for-sale balance and becomes withdrawable cash. Their remaining balance stays for sale, checkpointed at the current accumulator. The same settle function works for a later pool id; this pass only has a buyer for pool 0.

Alice holding 10 of 100 unsold tokens can sell only 1 when someone buys 10 pool-1 tokens. She cannot be the first in line to sell all 10. She cannot forgo the 1 that is already sold. She can forgo the other 9 after settling.

## Operations

**Scout purchase.** Allowed under the same buying rules as today, including after success until the recipient's claim window closes or acceptance closes. Increases `pot` and `unsoldSupply[0]`. Mints pool-0 tokens checkpointed at the current `soldPerToken[0]`, so a late purchase is not already sold. The recognition receipt is unchanged and still carries no claim.

**Normal donation.** Increases `pot` and that buyer's donated balance. Does not mint pool-0 tokens and does not pass through forgo.

**Forgo.** Pool 0 only. Settle first. Convert the requested amount, up to the holder's settled unsold pool-0 balance, from for-sale to donated. Decrease `unsoldSupply[0]` by the same amount in that transaction. Already-sold tokens and already-withdrawable cash stay. Forgo at pool 1 is not this operation and must revert: a reimburser abandoning a claim is a different right, not specified here.

**Reimburse.** After success, before the pot is taken or released, and only while `unsoldSupply[0] > 0`. The payer names a maximum. The contract buys `min(maximum, unsoldSupply[0])`, subject to the floor refund above. That is the only buyer, the only price, and the only allocation. The payer receives non-transferable pool-1 tokens of equal face value. Their cash is `owed[0]`, not `pot`.

**Withdraw.** The caller pulls their withdrawable cash. This does not restore tokens and does not decrease `pot`.

**Recipient claims.** Pays `pot` only, to the authorized payout, under the existing window and authorization rules. Sets the pot taken. Does not pay `owed`. Voids every unsold balance at every level, including donated.

**Recipient refuses after success, or the claim window elapses.** The pot is released to token holders. It is not given to the recipient, and it is not split by old claim shares. A holder burns their own settled unsold tokens, at pool 0 or pool 1, and their donated tokens, and receives that face value from `pot`. Sold tokens are not in that balance; those holders use withdraw instead. The recognition receipt stays.

**Failure.** The existing receipt refund is the door. Returning a receipt pays the caller's remaining unsold pool-0 and donated face value for that contribution and burns those tokens. It does not pay principal already sold onward; that principal is redeemed by the pool-1 holder, or is still sitting in `owed[0]` if the scout has not withdrawn. A fully reimbursed scout can still return the receipt and receives no second payment. Refunds and pool-1 purchases still cannot both be open: purchases require success, refunds require failure.

Both sides of the cap are the same number. A pool-1 purchase reverts when `unsoldSupply[0]` is zero. A forgo reverts when it asks for more than that holder's settled unsold pool-0 balance. Neither walks the other list.

## Pool 2 is postponed, not implied

The N-to-N+1 check is there so raising `MAX_POOL_ID` is a one-line change plus tests, not so that pool 2 exists. Do not ship a pool factory, a loop, or an ERC-1155 token id per pool.

Opening pool N+1 later requires `unsoldSupply[N] == 0`. Equal supplies are the wrong test: forgo makes pool 0 and pool 1 unequal on purpose. New scout purchases must also have stopped, or pool 0 becomes unsold again and the "caught up" condition never stays true. That freeze is a product decision for the day pool 2 is wanted. It is not granted by deleting the assertion.

Pool C, if ever added, reimburses pool-B holders the same way pool B reimbursed scouts. There is still one pot. The latest unsold tokens are the only redemption of that pot. Earlier holders are already paid, or are owed a withdrawal. Nobody is paid more than they put in. There is still no choice of which pool to reimburse: only the earliest not-yet-full pool is for sale. That rule is what keeps a longer chain from becoming seniority or a market.

## Events and clients

Emit enough to reconstruct, without reading stale storage: scout purchase, normal donation, forgo, pool purchase (buyer, pool id bought from, allocated amount, refunded dust), holder settlement (holder, pool id, sold amount), withdrawal, pot claimed, pot released, token redemption (holder, pool id or donated, amount). Reuse existing receipt events for the ERC-1155 itself.

SDK folds that assume claim shares, generations, or a `grossContributions` reclaim have to follow these events. The UI must not show a voided or sold claim as collectible. Copy does not need to explain pools.

## Tests that define done

- A scout and a normal donor both get their own principal back if the recipient refuses or the window elapses, and the scout does not receive the donor's money.
- A partial reimbursement pays each scout only their pro-rata share, including a scout who has not yet interacted. A second scout cannot drain the new cash by acting first.
- Forgo after a partial purchase settles the sold slice, converts only the unsold remainder, and does not let `unsoldSupply` go below what pool 1 has already bought.
- A scout purchase after a partial reimbursement is not already sold, and the next reimbursement includes it.
- A fully reimbursed scout's reclaim of the pot pays nothing. The pool-1 donor redeems that principal if the recipient never takes it, and gets nothing if the recipient does take it.
- The recipient cannot claim `owed` cash. A scout can still withdraw after the recipient claims.
- Floor dust is returned to the reimbursing buyer, not left in the pot and not minted as an extra token.
- Pool 2 cannot be minted. Failure refund of a receipt does not double-pay a scout who already sold their tokens.
- No function walks holders. A purchase with many holders is one transaction whose gas does not depend on holder count.
