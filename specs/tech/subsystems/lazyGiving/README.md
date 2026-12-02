# LazyGiving

Individual crowdfunding projects. See [docs/end-user/lazyGiving/assurance-contracts.md](/docs/end-user/lazyGiving/assurance-contracts.md) and [docs/end-user/lazyGiving/retroactive-funding.md](/docs/end-user/lazyGiving/retroactive-funding.md) for the user-facing explanations.

  - Kickstarter-style assurance contracts with non-transferable ERC-1155 recognition receipts. Later donations to successful projects reimburse early contributors pro rata at cost; no one receives interest, a premium, or a profit.

## Smart contracts

`AssuranceContract` and `ERC1155PrimaryMarket` — ERC-1155 project contracts with threshold-based funding, deadlines, and refunds. Located in `hardhat/contracts/individual-projects/`.

Design decisions:
  - **Target lifecycle: failure is terminal** ([ADR 0027](../../../decisions/0027-terminal-failure-and-full-forgo.md)). Live condition failure blocks new funding; `noteFailure` or the first receipt refund records it permanently. A retry needs a new project. A deadline alone is not necessarily failure; the condition decides. This is part of the unimplemented pool replacement, not a claim about all current contract paths.

## Retroactive reimbursement

The target accounting is [reimbursement pools](reimbursement-pools.md) ([ADR 0025](../../../decisions/0025-reimbursement-pool-chain.md)). It is not implemented yet. The contracts still use the superseded claim-share ERC-20 from [ADR 0013](../../../decisions/0013-checkpointed-reimbursement-claim-tokens.md): non-1:1 shares, generation retirement, and a parallel paid-in mapping. Do not extend that machine. Implement the pool spec instead.

The revised integer accounting is a model-tested candidate ([proposed ADR 0026](../../../decisions/0026-preserve-fractional-reimbursement-through-forgo.md)). Run the [executable rational/integer models](reimbursement-pools.md#executable-models) before contract replacement; compare Solidity against them. The original rounding and forgo-baseline formulas have executable counterexamples.

[ADR 0028](../../../decisions/0028-reimbursement-payment-guards.md) adds contract-level rejection when no scout exposure remains and a payer guard against a pending reimbursement losing its conditional redemption right through an intervening claim. Claim-window expiry takes effect before stored release is recorded. These remain target contract behavior; the models cover the exposure and claim-state guards, not timestamp expiry.

LazyGiving still has no secondary market. Receipts stay non-transferable and still do not carry the reimbursement right. The generic `ERC1155SecondaryMarket` contract remains in the repository for legacy or non-LazyGiving uses, but it is not part of this product flow.

## SDK

Fold functions reconstruct project state, contributions, assurance refunds, reimbursement donations, claims, and withdrawals from raw events. On-chain view functions provide current balances, thresholds, deadlines, and reimbursement state.

## Composability

`AssuranceContract` separates measurement (`IProgressSource`), judgment (`IAssuranceCondition`), and money, which makes contracts composable. See [composability.md](composability.md) for the seams, combinator semantics, and invariants (product view: [specs/product/composability.md](/specs/product/composability.md)).

## Matching funds

[matching.md](matching.md) — "we'll put up half if you raise the other half." Fixed gap-fill works today with zero new code (a matcher is just a buyer; the all-or-nothing refund logic supplies the conditionality); partial-proportional matching is an additive `MatchingPool` pledger contract (seam 4). Strategy/framing: [credible-solution/matching-funds.md](/docs/end-user/commonality/vision-and-strategy/credible-solution/matching-funds.md).

## UI

See [ui.md](ui.md).
