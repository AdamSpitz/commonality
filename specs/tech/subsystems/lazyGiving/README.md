# LazyGiving

Individual crowdfunding projects. See [docs/end-user/lazyGiving/assurance-contracts.md](/docs/end-user/lazyGiving/assurance-contracts.md) and [docs/end-user/lazyGiving/retroactive-funding.md](/docs/end-user/lazyGiving/retroactive-funding.md) for the user-facing explanations.

  - Kickstarter-style assurance contracts with non-transferable ERC-1155 recognition receipts. Later donations to successful projects reimburse early contributors pro rata at cost; no one receives interest, a premium, or a profit.

## Smart contracts

`MultiERC1155AssuranceContract` — ERC-1155 project contracts with threshold-based funding, deadlines, and refunds. Located in `hardhat/contracts/individual-projects/AssuranceContracts.sol`.

Design decisions:
  - **Failure is terminal** ([ADR 0027](../../../decisions/0027-terminal-failure-and-full-forgo.md)). Live condition failure blocks new funding; `noteFailure`, early refusal or the first receipt refund records permanent failure. A retry needs a new project. A deadline alone is not necessarily failure; the condition decides. These are the source implementation's rules; existing immutable deployments retain their original lifecycle.

## Retroactive reimbursement

The source implementation uses [reimbursement pools](reimbursement-pools.md) ([ADR 0025](../../../decisions/0025-reimbursement-pool-chain.md)). Internal original-unit shares replace the old claim-share ERC-20, generation retirement and paid-in reclaim mapping. Existing immutable deployments retain [ADR 0013](../../../decisions/0013-checkpointed-reimbursement-claim-tokens.md); SDK ABI/event decoding keeps that legacy path separate.

The retained-remainder accounting ([ADR 0026](../../../decisions/0026-preserve-fractional-reimbursement-through-forgo.md)) has executable rational/integer models and differential Solidity tests. The original rounding and forgo-baseline formulas remain executable counterexamples. Run `ReimbursementPoolsModel.test.js` and `ReimbursementPools.test.js` when changing accounting.

[ADR 0028](../../../decisions/0028-reimbursement-payment-guards.md) adds contract-level rejection when no scout exposure remains and a payer guard against a pending reimbursement losing its conditional redemption right through an intervening claim. Claim-window expiry takes effect before stored release is recorded. Solidity tests cover timestamp expiry, payment guards and permissionless release; SDK folds derive effective expiry from current chain time.

LazyGiving still has no secondary market. Receipts stay non-transferable and still do not carry the reimbursement right. The generic `ERC1155SecondaryMarket` contract remains in the repository for legacy or non-LazyGiving uses, but it is not part of this product flow.

## SDK

Fold functions reconstruct project state, contributions, assurance refunds, reimbursement donations, claims, and withdrawals from raw events. On-chain view functions provide current balances, thresholds, deadlines, and reimbursement state.

## Composability

`AssuranceContract` separates measurement (`IProgressSource`), judgment (`IAssuranceCondition`), and money, which makes contracts composable. See [composability.md](composability.md) for the seams, combinator semantics, and invariants (product view: [specs/product/composability.md](/specs/product/composability.md)).

## Matching funds

[matching.md](matching.md) — "we'll put up half if you raise the other half." Fixed gap-fill works today with zero new code (a matcher is just a buyer; the all-or-nothing refund logic supplies the conditionality); partial-proportional matching is an additive `MatchingPool` pledger contract (seam 4). Strategy/framing: [credible-solution/matching-funds.md](/docs/end-user/commonality/vision-and-strategy/credible-solution/matching-funds.md).

## UI

See [ui.md](ui.md).
