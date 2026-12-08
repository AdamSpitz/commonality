# Solidity coverage baseline

**Baseline date:** 2026-12-08
**Command:** `npm run hardhat:coverage`
**Suite result:** 611 passing, 1 failing under instrumentation

This is an advisory report, not a gate. See [ADR 0002](../specs/decisions/0002-code-quality-metrics.md).
Generated HTML and JSON reports are intentionally gitignored under `hardhat/coverage/` and
`hardhat/coverage.json`; regenerate them when line-level detail is needed.

`npm run hardhat:test:raw` passed 612 tests. The coverage run failed one case,
`GasTankSettlementInvariant` "Deployer: two sponsors, shared bundle…", with an
unrecognized EntryPoint revert (`AA33`). That case passes without instrumentation.
Do not treat the coverage failure as a product regression until it reproduces
outside `hardhat coverage`.

## Compact baseline

| Area | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| All measured contracts | 92.87% | 69.49% | 91.49% | 93.82% |
| Content funding | 94.01% | 67.47% | 92.38% | 94.18% |
| Delegation and recurring pledges | 95.80% | 71.94% | 96.83% | 96.94% |
| Individual-project assurance | 96.89% | 71.82% | 96.95% | 97.35% |
| Sponsored gas | 86.14% | 64.64% | 83.51% | 88.41% |

The July 2026 aggregate was higher on statements because several paymaster-face
files were thinner in the tree then. Branch coverage is the number that matters
here, and it is still not a gate.

## Prioritized gaps

The table above is still the 2026-12-08 `npm run hardhat:coverage` run. Do not
treat a later branch-number change as a gate (ADR 0002). Tests added after that
run are in `npm run hardhat:test:raw`, including a real EntryPoint v0.6 two-sponsor
bundle (`GasTankSettlementInvariantV06`). The coverage-instrumented `AA33` on the
v0.7 deployer settlement invariant is still not a product regression.

1. **Sponsored gas, v0.6 faces.** Policy tests and one real v0.6 bundle now exist.
   Branch coverage of the thin face files was 25% / 16.67% on the 2026-12-08 run
   and has not been remeasured. A coverage-instrumented v0.7 bundle can still fail
   with `AA33` (see above).
2. **Deployer gas tank refund shape.** Cap equality, a second UserOp in the same
   window, malformed calldata, call value, a missing primary action, a below-minimum
   contribution, an unregistered face, and a refund whose holder does not own the
   ids are now rejected without moving tank, face deposit, or wallet usage.
   Duplicate refund ids and `topUpFace` to a non-face now revert without moving
   user funds. Bundle oversubscription is not an open product decision: validation
   reserves `maxCost` or reverts, and [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md)
   is the settlement rule. Do not add a test that reopens it.
3. **Statement gas tank.** Replacement now requires a zero sponsor balance, and
   an unset or de-allowlisted codehash is rejected. Owner `topUpFace` to a
   non-face reverts, and a belief batch that omits the anchor reverts without
   a debit.
4. **GasTankFunder.** Slippage, expiry, zero output, a rejecting tank, and a
   failed WETH unwrap now revert without crediting the tank. Remaining branch
   coverage is 93.75%, not a money-path hole. No Uniswap fork.
5. **Recurring pledges.** `RecurringPledges` is 100% statements / 90% branches.
   A seeded create / warp / execute / cancel / revoke walk conserves wallet,
   notes, and unspent allowance. `updateSpendPolicy` does not rewrite a note
   already minted. Notes still have no replace function. A stranger
   `cancelScheduledSpend` and a direct spend while a delay is set now revert
   with the note token balance unchanged.
6. **Content receipt lifecycle.** `MaterializedContentTokens` is 53.57% branch
   and `ProspectiveContentTokens` is 60% branch. Claim authorization and
   transfer boundaries are still the money-adjacent hole outside sponsored gas.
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
