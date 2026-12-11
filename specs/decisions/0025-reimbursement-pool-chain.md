# 0025. Reimbursement is a chain of face-value pools

- **Status:** Accepted. Wording amended by [0034](./0034-repayment-not-a-sale.md); the mechanism is unchanged.
- **Date:** 2026-12-02
- **Supersedes:** [0013](./0013-checkpointed-reimbursement-claim-tokens.md); the leftover-principal consequence of [0024](./0024-refused-proceeds-return-to-each-payer.md)
- **Related specs:** [`specs/tech/subsystems/lazyGiving/reimbursement-pools.md`](../tech/subsystems/lazyGiving/reimbursement-pools.md)

## Context

The claim-share machine was hard to keep in a human head, including the head that designed it. Shares were not one-for-one with money, paid-off shares had to be retired by generation, and a parallel paid-in mapping existed so a normal donor could get money back if the recipient never took the pot. A scout who had already been reimbursed left that replacement principal stuck: nobody still held a claim on it.

The conservation story we actually wanted is simple. Scouts hold outstanding repayment claims, one for each payment-token unit they put in. A later donor's repayment pays those claims down at cost, pro rata, without visiting holders. If the recipient takes the pot, no claim redeems anything from it any more, but unpaid scout claims stay open for later donors to pay down. If the recipient never takes it, whoever still holds unpaid claims redeems them against that pot.

## Decision

Replace the claim-share ERC-20 with internal cost balances in the assurance contract. One unit equals one payment-token unit the scout put in. The recipient's pot is separate from the repayment balance. Later donors pay down still-unpaid scout claims at cost, pro rata, in O(1), before or after the recipient claims. Because each repayment pays a fraction of what is still unpaid, the lazy pay-down uses one multiplicative running product, not an additive per-claim accumulator. Scouting closes at success, so the set of scouts is frozen before any reimbursement; that bounds how small the running product can get and removes any need for a scale counter or epoch reset. Its payment is a withdrawal owed to those holders, not cash the recipient can claim. Donated balances are a side balance, not a claim. The pay-down rule was written as pool N to pool N+1, with `MAX_POOL_ID` fixed at 1. [0030](./0030-freeze-reimbursement-shares.md) later dropped the pool id; the repayment meaning did not change.

The living rules, invariants, and tests are in the related spec.

## Alternatives considered

- **Keep the share accumulator and only rename it.** Rejected. The generation retirement, non-1:1 share price, and `grossContributions` ledger were the complexity we could not audit by inspection.
- **Hand each scout's tokens to the reimbursing donor at payment time.** Rejected. The contract has no holder list, so it cannot move Alice's tokens and Bob's in the donor's transaction. Moving them before each scout withdraws also creates two claims on one deposit. A personal purchase is the secondary market [ADR 0003](./0003-reimbursement-only-retroactive-funding.md) forbids, even at face value.
- **Iterate holders, or keep an on-chain holder array, so the obvious transfer can be eager.** Rejected. Gas would grow with contributor count.
- **Make the recognition receipt the claim.** Rejected again. Normal donors and scouts hold the same receipt with different rights. [0013](./0013-checkpointed-reimbursement-claim-tokens.md) already rejected this.
- **A generic pool-factory chain now.** Postponed. The N-to-N+1 rule is in the contract so a later pool is a constant change, not a rewrite. Shipping the factory, a loop over pools, or an ERC-1155 id per pool adds surface area nothing in this pass can exercise. Opening a later pool also requires new scout purchases to have stopped; deleting the cap does not decide that.
- **A checkpoint-ready transfer hook, as in 0013.** Rejected for this design. It made a non-market look like a market. Reconsider only with the counsel review ADR 0003 already requires.
- **Price tokens at a fixed multiple of the payment token.** Rejected. The pools must be one-for-one with each other. A second price adds rounding and no right.

## Consequences

Lazy rounding cannot be allocated exactly in O(1). Every rounding step therefore treats holders as having been paid down slightly less. As a result, reimbursement cash always covers every withdrawal in any order. The shortfall of at most one unit per rounded-up settlement falls on the pot, and it matters only if the pot is released. Rounding can never overpay anyone or make one scout's reimbursement depend on another's timing.

Scouting closes at success, and normal donations stay open until the claim. Late money carries no reimbursement right that competes with the scouts who took the early risk, and popular projects can still be overfunded for the creator. Reopening scouting after success would bring back a cheap attack on the running product's precision, and with it the need for a scale counter.

The recipient claims once. After the claim, only reimbursement and forgo remain, so the creator cannot receive more through this project. Today's contracts allow repeat claims within the window. That ends with this design.

A fresh session can implement from the related spec without reconstructing this conversation. Until that lands, the deployed contracts still behave as 0013 plus 0024.

Later donors, not a stuck balance, hold the principal after a scout is reimbursed. They get it back only if the recipient never takes the pot. A repayment paid after the claim carries no redemption of the pot; it is purely a donation that reimburses scouts. That is still at cost: nobody receives more than they put in, and there is still no choice of counterparty or price.

Revisit the pool-2 cap only when we want later donors to reimburse earlier reimbursers, and only after solving the leftover-crumbs problem and freezing pool-1 purchases before pool 2 opens (see the spec). Revisit the no-transfer rule only through counsel and a new ADR superseding 0003 where needed.
