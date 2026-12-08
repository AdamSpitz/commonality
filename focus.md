# Current focus

High-level work we are actually concentrating on right now. Not a to-do list — those live in [TODO.md](./TODO.md) and the [testnet working plan](./workflow/testnet-working-plan.md). At most three items. Keep this file current.

- Walk the remaining `review.security.contract-audit` findings one at a time, and fix the ones that hold up against the code. Latest run (2026-12-08, still fail): `verifier/results/review.security.contract-audit/2026-12-08T21-17-07.189Z-8f172f46.json`. The high finding (verified-beneficiary projects froze the payout address at creation) is fixed: those projects now read the current payout at claim time. Next, medium: `releaseBeneficiaryControl` undoes the one-way control the specs claim. The older gas-tank enrollment finding is already fixed.
