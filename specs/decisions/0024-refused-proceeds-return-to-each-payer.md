# 0024. Refused or unclaimed proceeds return to each payer

- **Status:** Accepted; the leftover-principal consequence is superseded by [0025](./0025-reimbursement-pool-chain.md)
- **Date:** 2026-12-02
- **Supersedes:** the claim-share surplus sentence in [0015](./0015-per-project-beneficiary-proceeds.md)

## Context

A normal donor pays and gives up any later reimbursement, on the assumption that the project happens and the recipient actually takes the money. A scout keeps an at-cost claim for the case where the recipient does take it.

After success, a refusal or 90 days of silence used to split the unclaimed balance by claim-share. Normal donors have no shares, so a small scout could take their money. If nobody had shares, the balance was stuck. Taking a surplus also left the reimbursement claim alive, so the same principal could be paid again.

## Decision

If the project fails, or it succeeds and the recipient refuses or never claims, each contributor gets back what they personally paid. That includes normal donors. A scout is not paid that amount again by a later retroactive donation. Money a later donor already returned stays reserved for that scout and is not paid a second time.

The rest of ADR 0015 stands. Proceeds stay in the project. A refusal before success still uses the ordinary receipt refund.

## Alternatives considered

- **Keep the claim-share split and only fix the freeze and the double pay.** Rejected. It still lets a scout take a normal donor's money when the recipient never accepts it.
- **Make everyone return their receipt.** Rejected for this pass. The reclaim action can pay each recorded contribution without a second token transfer. Receipts stay as recognition.

## Consequences

A contribution is recorded even when it takes no reimbursement claim, so the return has something to pay. Once returns are open, new retroactive donations are refused and unpaid claims no longer show as collectible.

If a scout was already fully reimbursed, their reclaim pays nothing. The original principal that the retroactive donation was meant to replace can remain in the contract. Returning that leftover to the retroactive donors needs its own accounting and is not part of this decision.
