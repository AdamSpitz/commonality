# 0034. Describe repayment as repayment, not a sale

- **Status:** Accepted
- **Date:** 2026-12-11
- **Amends wording of:** [0025](./0025-reimbursement-pool-chain.md). Does not change the mechanism in [0030](./0030-freeze-reimbursement-shares.md) or [0003](./0003-reimbursement-only-retroactive-funding.md).
- **Related specs:** [`specs/tech/subsystems/lazyGiving/reimbursement-pools.md`](../tech/subsystems/lazyGiving/reimbursement-pools.md), [`specs/product/legal/2026-12-review/README.md`](../product/legal/2026-12-review/README.md)

## Context

ADR 0025 explained the conservation story as scouts holding "for-sale tokens" that a later donor's pool "buys at face value." That was a metaphor for an internal cost balance. The mechanism is still: a scout can get back what they put in, never more, and cannot transfer the claim. A lawyer or regulator reading the ADR first would see a market. The December 2026 legal review decided to recast that wording. ADR immutability normally forbids editing an accepted record; this file is the decision that the sale metaphor itself was the mistake, so the living spec and the 0025 narrative were corrected in place and this record says why.

## Decision

Call the thing an outstanding repayment claim that later donations pay down at cost. Do not describe the chosen mechanism as a sale, a purchase of scout tokens, or a buyer. Rejected alternatives may still say "market" when the point of the alternative was that it would have been one. Code names may follow when convenient. Do not add transfers, a bonus, or delegate pay.

## Alternatives considered

- **Leave 0025 untouched and only fix the living spec.** Rejected. The ADR is what a careful reader opens first.
- **Supersede 0025.** Rejected. The mechanism decision stands. Only the words were wrong.

## Consequences

Internal docs no longer teach a reader to see a secondary market in the repayment design. A future edit that reintroduces sale, buy, or return language for this flow should be treated as a legal change, not a wording tweak.
