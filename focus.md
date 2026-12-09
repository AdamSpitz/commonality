# Current focus

High-level work we are actually concentrating on right now. Not a to-do list — those live in [TODO.md](./TODO.md) and the [testnet working plan](./workflow/testnet-working-plan.md). At most three items. Keep this file current.

- Walk the remaining `review.security.contract-audit` findings one at a time, and fix the ones that hold up against the code. The latest run failed on 2026-12-09 (`verifier/results/review.security.contract-audit/2026-12-09T14-39-59.881Z-5ed18a9a.json`). The high finding on unsettled gas quotes was addressed by reserving open quotes against owner withdrawals and requiring enough settlement gas on v0.7. Sponsored refunds now require the caller's own receipts and approval before the refund. The next medium finding is that releasing a live failure does not record it, so a changing condition can revive the project after the work id is free. The remaining low finding is that forgo still works after claim.
