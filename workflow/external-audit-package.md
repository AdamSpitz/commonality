# External audit package

Prepared for a later engagement. Do not hire or contact an auditor from this file.

Mainnet deposits stay blocked until that audit exists and its findings are dispositioned. An internal AI audit is the pre-read, not the audit.

## Hand them

- [smart-contract-audit-2026-03-21.md](./reviews/smart-contract-audit-2026-03-21.md)
- [contract-adversarial-plan.md](./contract-adversarial-plan.md)
- [contract-finding-index.md](./contract-finding-index.md) (includes the accepted-risk register)
- [security-recoverability.md](./security-recoverability.md)
- [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md) as the gas settlement rule, not an open product question
- A bytecode match of whatever is deployed, when a deployment exists

## Scope, in this order

1. Assurance contracts and reimbursement: conservation equation in `MultiERC1155AssuranceContract`, refunds, success lock, claim wait, stage flags. Reimburser funds never enter `pot`.
2. Delegatable notes and recurring pledges: who can pull tokens, and what happens when a pull fails. Residuals stay on the source note.
3. Content funding escrow and creator veto: separator injection, frozen deadlines, fee-on-transfer, receipt bridge, payout rotation. Several of these were fixed in the 2026-12-03 internal review. Re-check the fixes; do not rediscover the old code.
4. Sponsored gas: both tanks, both paymaster faces, `GasTankFunder`, EntryPoint deposits. Check that a bundle cannot charge more than the reserved quotes.
5. Owner levers that can redirect funds, and the accepted-risk register.

## Out of scope

UI, indexer, AI services, and faucet tokens (`FreeERC20`, `FreeERC1155`).

## Still not done by tests

- The 2-of-3 Safe, the 48-hour timelock, and the immediate verifier-revoke path in security-recoverability.md.
- Indexer or UI trust of `beneficiaryId()` and content ids. Contracts must reject the spoof; a client that displays one anyway is a separate gap.
- A coverage percentage gate. ADR 0002 keeps coverage advisory.
