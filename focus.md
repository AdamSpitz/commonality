# Current focus

High-level work we are actually concentrating on right now. Not a to-do list — those live in [TODO.md](./TODO.md) and the [testnet working plan](./workflow/testnet-working-plan.md). At most three items. Keep this file current.

- Walk the remaining `review.security.contract-audit` findings one at a time, and fix the ones that hold up against the code. The latest run failed on 2026-12-09 (`verifier/results/review.security.contract-audit/2026-12-09T02-05-20.343Z-06377f1e.json`). The old high finding stayed fixed. Early note approval now checks the schedule the donor saw. New work reservations use the assurance contract's outcome, which preserves recorded success when the wrapper's success view lapses. Sponsored buys now check payment balance and allowance before reserving gas, including approvals and buys earlier in the same batch. Next, review receipt burns during live, unlocked success.
