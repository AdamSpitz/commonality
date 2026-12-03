# 0027. Failure is terminal and full forgo removes all future exposure

- **Status:** Accepted; implemented and tested in source, not deployed by this change
- **Date:** 2026-12-02
- **Amends:** [0025](./0025-reimbursement-pool-chain.md); accounting candidate in [0026](./0026-preserve-fractional-reimbursement-through-forgo.md)
- **Related spec:** [Reimbursement pools](../tech/subsystems/lazyGiving/reimbursement-pools.md)

## Context

The old subsystem overview allowed revival after failure, whereas the pool model
treated failure as terminal. Contributors need a predictable refund lifecycle.
An amount-based forgo also leaves fractional exposure after the displayed whole
balance is forgone, contrary to the promise to stop reimbursing that scout.

## Decision

Live condition failure blocks new funding and success-dependent actions unless
success was already recorded. `noteFailure` or the first receipt refund records
permanent failure; later condition changes cannot revive the project. A retry
requires a new project. A deadline is interpreted through the condition rather
than treated as failure independently.

Add full forgo alongside partial forgo. Settle earned reimbursement, convert the
floored unsold amount to donated balance, and burn every remaining share. Preserve
earned cash and its fractional remainder. No future reimbursement accrues to the
position. Full forgo is available even for zero displayed unsold balance and is
idempotent. It counts as one exposure-reducing forgo in the error bound.

## Alternatives

- Revive failed projects while refunds are available: rejected because outcomes
  would depend on the race between new funding and exits.
- Implement “forgo all” as partial forgo of the displayed balance: rejected because
  remaining fractional exposure can earn later cash.
- Sweep earned fractions into donated principal: rejected because already-earned
  reimbursement must remain separate from future exposure.

## Consequences

The contracts still need lifecycle integration tests; the shared model harness
does not simulate live condition changes. Full forgo may leave residual integer
sale budget with no active shares. Clients suppress reimbursement in that case.
Aggregate dust bounds and immutable receipt-price refund rules are specified in
the living spec.

ADR 0025's original statement of a loss per settlement is superseded by the
retained-remainder accounting in the living spec and candidate ADR 0026: settlement
timing adds no rounding loss, while forgo count affects the bound. Its description
of a later pool as a constant change is superseded: pool 2 requires frozen minting,
share accounting, and a fresh lifecycle and precision review.
