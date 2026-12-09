# Current focus

High-level work we are actually concentrating on right now. Not a to-do list — those live in [TODO.md](./TODO.md) and the [testnet working plan](./workflow/testnet-working-plan.md). At most three items. Keep this file current.

- Walk the remaining `review.security.contract-audit` findings one at a time, and fix the ones that hold up against the code. Latest run (2026-12-09, fail): `verifier/results/review.security.contract-audit/2026-12-09T02-05-20.343Z-06377f1e.json`. The old high finding is fixed and did not come back. This pass fails on three medium findings: early note approval is not bound to the schedule the donor saw; a succeeded work slot can be released when the wrapper's success view lapses; a reverting sponsored buy still spends tank ETH. One low finding: a holder can burn receipts during live, unlocked success and strand that contribution. Next: walk those one at a time against the code.
