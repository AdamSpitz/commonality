# 0033. One delay per note

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related specs:** [`specs/tech/subsystems/delegation/waiting-period.md`](../tech/subsystems/delegation/waiting-period.md), [`specs/tech/subsystems/delegation/spend-classification.md`](../tech/subsystems/delegation/spend-classification.md)

## Context

Delegated spends had two delays, a fine list, flaggers, and a strict mode. Classification could rewrite an in-flight deadline, and a contract-wide flag skipped spend checks for every note while a scheduled purchase ran. That machinery was larger than the control it bought: one wait the donor can cancel, or no wait.

## Decision

A note stores one delay. A pledge stores that same delay and copies it onto notes it mints, including splits and cash that comes back from a receipt.

The delegate spends immediately when the delay is zero. Otherwise he schedules the whole note. The deadline is `block.timestamp` plus that note's delay at schedule time, and a later `setSpendDelay` does not move it. The donor can approve early or cancel. The delegate can cancel. Anyone can execute after the deadline. `executeScheduledSpend` reverts if the spend is not due. Replacing or revoking the delegate clears the pending spend.

Scheduled execution authorizes that saved purchase only. The authorized-market check stays. Receipt notes and their reimbursement claims stay.

This supersedes [ADR 0017](./0017-spend-classification.md) for classification and flaggers. [ADR 0018](./0018-pledge-classification-before-first-note.md) no longer applies to a fine list or a second delay. Its 72 hour deposit prefill remains a form default.

## Alternatives considered

- **Keep the fine list and drop only flaggers.** Rejected. The list was the other delay, and the route check existed only to feed it.
- **Let a later delay edit move an in-flight deadline.** Rejected. The schedule is a commitment with a fixed end. She approves it if she wants it paid now.
- **Leave `executeScheduledSpend` able to return without paying when a revision pushes the deadline out.** Rejected with the revision path. A success result must mean the spend executed.

## Consequences

`SpendRouteVerifier` is gone. Callers of the old policy methods and the old pledge arguments have to change together. What would make us revisit is a concrete need for a second treatment of some payees that cannot be expressed as her one delay plus cancel or early approve.
