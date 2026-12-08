# Solidity coverage baseline

**Baseline date:** 2026-12-09
**Command:** `npm run hardhat:coverage`
**Suite result:** 634 passing, 5 failing under instrumentation

This is an advisory report, not a gate. See [ADR 0002](../specs/decisions/0002-code-quality-metrics.md).
Generated HTML and JSON reports are intentionally gitignored under `hardhat/coverage/` and
`hardhat/coverage.json`; regenerate them when line-level detail is needed.

`npm run hardhat:test:raw` is the product suite. The coverage run failed the
known `GasTankSettlementInvariant` deployer bundle, the three seeded gas grammars
that use the same real EntryPoint, and the EIP-170 size check. All five are
instrumentation: EntryPoint `AA33`, and `DelegatableNotes` runtime size reported
as 42008 against the 24576 ceiling because coverage bytecode is larger. Those
cases pass without instrumentation. Do not treat them as product regressions.
Do not weaken the assertions, skip the tests, or mark them expected so the
coverage command looks green. A special case in the test file can leak into
the real suite and hide a real fee bug or a real size overrun. The coverage
command is a report, not a gate.

## Compact baseline

| Area | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| All measured contracts | 94.46% | 71.48% | 93.40% | 95.25% |
| Content funding | 94.01% | 67.74% | 92.38% | 94.18% |
| Delegation and recurring pledges | 98.47% | 74.46% | 98.41% | 99.39% |
| Individual-project assurance | 97.13% | 74.77% | 97.71% | 97.76% |
| Sponsored gas | 90.76% | 67.68% | 90.72% | 92.50% |

The July 2026 aggregate was higher on statements because several paymaster-face
files were thinner in the tree then. Branch coverage is the number that matters
here, and it is still not a gate.

## Prioritized gaps

This table is the 2026-12-09 `npm run hardhat:coverage` run. A branch-number
change is not a gate (ADR 0002). Seeded grammars live in
`hardhat/test/properties/SeededMoneyGrammars.test.js` and
`RecurringPledgeConservationFuzz.test.js`. They pass under `hardhat:test:raw`.

1. **Sponsored gas, v0.6 faces.** Still the thin files: `DeployerGasTankPaymasterV06`
   and `StatementGasTankPaymasterV06` are 33.33% branch (lines 29–30 and 54, and
   26–27 and 52). A real v0.6 two-sponsor bundle exists and passed under
   instrumentation. The v0.7 deployer bundle still fails with `AA33` only when
   instrumented.
2. **Deployer gas tank.** 69.70% branch. Remaining lines are owner deposit helpers
   (185–186, 200), not the refund-id or cap paths. Settlement is ADR 0032. Do not
   add a test that reopens bundle oversubscription.
3. **Statement gas tank.** 67.35% branch. Anchor-omission, codehash, and
   non-face top-up rejections are tested. Uncovered lines include 170, 184, and 316.
4. **GasTankFunder.** 93.75% branch. Not a money-path hole. No Uniswap fork.
5. **Notes and pledges.** `DelegatableNotes` is 71.12% branch (uncovered 222, 722).
   `RecurringPledges` is 90% branch. Seeded walks conserve tokens. Notes have no
   replace function.
6. **Content receipts.** `MaterializedContentTokens` is still 53.57% branch.
   `ProspectiveContentTokens` is 70% branch. Transfer and burn boundaries are
   tested on factory clones; the leftover branches are not a new money hole.
7. **PublishedData** is 45.45% statements. It does not move funds. `FreeERC20`,
   `FreeERC1155`, and `ReputationPointsToken` stay out of the mainnet priority list.

## Interpretation notes

- Interfaces contain no executable behavior; their 100% entries are not evidence
  of runtime testing.
- `FreeERC20` and `FreeERC1155` are local/testnet faucet utilities, so their low
  coverage is not a mainnet money-safety priority.
- Constructor-generated and defensive branches can be difficult for Istanbul to
  attribute, but none are currently classified as intentionally unreachable.
  Document a specific reason beside any future exclusion rather than suppressing
  a whole contract or chasing the aggregate percentage.
- Revisit a narrowly scoped contract coverage floor only near mainnet and only by
  an explicit ADR, as required by ADR 0002.
- This baseline does not clear mainnet deposits. The external audit in
  `workflow/contract-adversarial-plan.md` is still open. Gas-tank settlement
  is already decided in [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md).
