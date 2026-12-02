# 0026. Preserve fractional reimbursement through forgo

- **Status:** Proposed; executable-model validated, not implemented in contracts
- **Date:** 2026-12-02
- **Amends if accepted:** the rounding/accounting consequences of [0025](./0025-reimbursement-pool-chain.md); its economic pool design stands
- **Related spec:** [reimbursement pools](../tech/subsystems/lazyGiving/reimbursement-pools.md)

## Context

Two candidate lazy accounting rules were unsound. Adding a ceiling-minus-floor unit
to global supply on settlement inflated the sale budget and invalidated the product
precision argument. Replacing that with original-unit shares fixed supply inflation,
but resetting a floored credit baseline on forgo erased fractional history. A legal
three-holder sequence then promised 14 units of reimbursement from 13 paid in.

The executable regressions are in
[`ReimbursementPoolsModel.test.js`](../../hardhat/test/ReimbursementPoolsModel.test.js).
They compare an eager exact-rational economic oracle with a separate integer candidate.

## Proposed decision

Keep original-unit shares and the multiplicative product. On settlement, accrue the
product decrease against current shares, pay whole units, and preserve the fractional
remainder with a product checkpoint. Forgo settles first, removes rounded-up shares,
and preserves earned fractions and lifetime cash credits. Redemption burns shares
without subtracting an obsolete credit baseline from zero later.

Bound product rounding over the entire protocol-allowed history: positive purchases
number at most `MAX_TOTAL`, each introduces at most `MAX_TOTAL/SCALE` unrounded payment
units of error, and their total is at most `MAX_TOTAL²/SCALE`. Gas is not a lifetime
bound. An integer payout can differ by a whole unit even if product error is tiny.

Each positive forgo may surrender less than one additional unsold unit through share
rounding. The reference comparison therefore uses a bound depending on forgo count,
not the rejected fixed less-than-one-unit guarantee. Model results and proofs are in
the living spec; eventual Solidity must be compared against both models.

## Alternatives considered

- **Reset the floored baseline after forgo.** Rejected by the 14-from-13 regression.
- **Cap credits at available cash.** Rejected: this would make payment depend on
  settlement order and conceal unfunded entitlements.
- **Round each settlement independently and discard fractions.** Rejected: losses
  would depend on how often a holder settles.
- **Claim fixed sub-unit error through arbitrary forgoes.** Rejected: rounded-up share
  removal can surrender exposure on every positive forgo.

## Consequences

This candidate preserves settlement-schedule independence, strict subtraction of
funded liabilities, and O(1) purchase/holder operations. It leaves bounded dust after
forgo and can leave pot dust after release. A full buyout with forgo need not credit
every unit bought. The economic design, no-transfer rule, and pool-2 cap are unchanged.

The arithmetic harness is evidence for this proposal, not evidence about deployed
contract behavior, external-call safety, receipt authorization, events, or gas.
