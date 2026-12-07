# 0030. Freeze reimbursement shares at the first reimbursement

- **Status:** Accepted
- **Date:** 2026-12-07
- **Supersedes:** [0026](./0026-preserve-fractional-reimbursement-through-forgo.md)
- **Amends:** [0013](./0013-checkpointed-reimbursement-claim-tokens.md), [0025](./0025-reimbursement-pool-chain.md), [0027](./0027-terminal-failure-and-full-forgo.md)
- **Related spec:** [reimbursement pools](../tech/subsystems/lazyGiving/reimbursement-pools.md)

## Context

Letting a scout shrink their claim after some reimbursement has already landed forces the contract to remember every historical split, including fractions too small to withdraw, without updating every funder. That is the product `P`, the checkpoints, and the unsound "14 from 13" failure [0026](./0026-preserve-fractional-reimbursement-through-forgo.md) was written to contain.

There are no users to stay compatible with.

## Decision

Scout shares freeze at the first reimbursement. Before that, a scout may forgo part or all of their claim, which becomes a plain donation. After `totalReimbursed > 0`, forgo reverts with `ReimbursementAlreadyStarted`.

Each scout's entitlement is then one calculation:

- earned = floor(shares * totalReimbursed / totalScoutShares)
- withdrawable = earned − already withdrawn
- unreimbursed value = floor(shares * (totalScoutShares − totalReimbursed) / totalScoutShares)

Scout shares are not burned on redemption. They are marked redeemed so the denominator stays fixed. There is no pool id, no `P`, and no legacy accounting version.

Rounding dust stays in the contract. There is no sweep.

## Consequences

A scout cannot say "I already got some back; give the rest of my claim to the other scouts" once repayment has started. If that power is needed later, add a blunt forgo that may lose unpaid dust, not the old product model.
