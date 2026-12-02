# 0028. Reimbursement payments preserve the payer's intended rights

- **Status:** Accepted; specified and partially model-tested, not implemented in contracts
- **Date:** 2026-12-02
- **Amends:** the client-only residual-budget guard in [0027](./0027-terminal-failure-and-full-forgo.md)
- **Related spec:** [Reimbursement pools](../tech/subsystems/lazyGiving/reimbursement-pools.md)

## Context

Full forgo can leave a positive integer sale budget with no scout exposure. A client
check cannot protect a pending payment if the last scout exits first. A creator claim
can also execute ahead of reimbursement, removing the reimburser's conditional pot
redemption right while leaving the charge unchanged.

## Decision

Reject reimbursement in the contract when no scout exposure remains. Preserve the
residual budget for accounting rather than charging payments into dust.

Reimbursement takes an explicit `requirePotOpen` guard. SDK/UI default to true before
the claim; callers may explicitly accept execution before or after claim with false.
Post-claim UI explains the irrevocable donation and submits false. A failed protected
payment is never automatically retried with weaker protection.

Claim-window expiry blocks funding, claim, and forgo even before release is recorded.
Anyone can record expired release, and redemption records it when needed. A claimed
pot never becomes released through expiry. The recipient still claims once, closing
creator donations as already decided in 0025.

Keep arbitrary payment-token decimals in the contract. Product token selection and
disclosure address economically material smallest units; no new precision restriction,
allowlist, or dust sweep is introduced.

## Alternatives

- Client-only exposure checks: rejected because pending and direct calls bypass them.
- Always accept a pre-claim payment after claim: rejected because the rights change.
- Always require an open pot: rejected because post-claim reimbursement is central.
- Block expiry only after someone records it: rejected because transaction ordering
  would change whether an expired project can still receive payments.
- Restrict token decimals: rejected because decimals alone do not measure unit value.

## Consequences

Payment guards precede charging. Models cover exposure and claim-state ordering;
contract tests must cover timestamps, authorization, and token calls. SDK event replay
must verify balances and derive effective expiry without waiting for a release event.
