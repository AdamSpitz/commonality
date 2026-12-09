# Current focus

High-level work we are actually concentrating on right now. Not a to-do list — those live in [TODO.md](./TODO.md) and the [testnet working plan](./workflow/testnet-working-plan.md). At most three items. Keep this file current.

- Keep rerunning `review.security.contract-audit` until it passes. The [December 9 run](./verifier/results/review.security.contract-audit/2026-12-09T14-39-59.881Z-5ed18a9a.json) found issues with unsettled gas quotes, sponsored refunds, releasing failed work reservations, and forgoing reimbursement after claim. Fixes for all four are in place. Rerun the audit against the fixes and review any remaining findings one at a time.
