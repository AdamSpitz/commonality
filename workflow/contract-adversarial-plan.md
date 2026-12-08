# Adversarial contract testing, then a scoped external audit

This is the higher-leverage path before mainnet deposits. It is not a coverage-percentage chase. Line coverage on production contracts is already about 94%. The holes are decision paths on contracts that spend other people's money, and the lack of an outside signature on the threat model.

Do the test work in this repo. Do not hire or contact an auditor from this plan. The audit section is a package to prepare, not a task to start.

## Why this, not more tests everywhere

Campaign accounting already has property checks, a seeded conservation walk, a large security-regression file, and integration tests through the indexer. Sponsored gas and standing pledges do not. Those are the paths a stranger can use to pull ETH or to keep pulling a pledger's tokens after the pledger tried to stop.

Known product blockers stay blockers. Tests do not close them:

- A funded enrollment still cannot be taken, but the enrollment and account-implementation rules are not a Sybil budget.

Gas-tank settlement is not one of those open decisions. [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md) is the rule: validation reserves `maxCost` or reverts, so a later operation in the same bundle cannot spend that balance again, and `postOp` refunds the unused part of the quote after a fixed buffer. Do not reopen bundle oversubscription or "the sponsor pays `maxCost`" as a product choice. The remaining check from that ADR is a real v0.6 EntryPoint run, not a new accounting rule.

## Work already started

`hardhat/test/RecurringPledges.test.js` now covers creation rejections, missing ids, the exact due boundary, `isDue` / `isFundable`, and a failed execution that must not advance `lastExecuted` or pull tokens.

`hardhat/test/GasTankFunder.test.js` now covers constructor zeros, an expired swap, a zero ETH out, and a tank that reverts after the swap. In each failure the caller keeps their USDC and the tank is not credited.

## Remaining test work, in order

1. **Deployer gas tank, adversarial not happy-path.** Extend `hardhat/test/DeployerGasTank.test.js` around the branches the 2026-07-24 baseline left thin (65% on `DeployerGasTank`): cap equality versus cap+1, a second UserOp in the same window, malformed call data length, a call with value, a missing primary action, a contribution below the minimum, a face that is not registered, and a refund whose ids do not match the holder. Pair each rejection with a balance assertion: tank, face deposit, and wallet usage unchanged.
2. **Statement gas tank, same shape.** `StatementGasTank.test.js` should get the enrollment cases that are policy, not just the happy fund: replace only when the current sponsor balance is zero, reject a codehash that is unset or not allowlisted, and reject `setApprovalForAll` aimed at anything other than the sponsored receipt token.
3. **GasTankFunder slippage and unwrap.** The router mock already enforces `amountOutMinimum`. Add one case where WETH `withdraw` fails (tank or recipient cannot receive ETH) and assert the whole call reverts. Do not add a live Uniswap fork unless a later item asks for it. The mock is the right layer for authorization and atomicity.
4. **Recurring pledges and the notes they mint.** One more case: after a successful period, the pledger revokes allowance and a stranger calls `executeDue`. Already covered for the revert. Still missing: the note created on the successful period keeps the delay from creation time, and a later `updateSpendPolicy` does not rewrite it. That is partly in the existing policy test. Add an explicit "failed replacement" only if notes gain a replace function. They do not today. Do not invent one.
5. **Seeded conservation for pledges.** Copy the style of `AccountingConservationFuzz.test.js`: one fixed seed, a few dozen create / warp / execute / cancel / revoke-allowance steps, and assert token balances. The notes contract plus the pledger's wallet plus unspent allowance must account for every amount. Change the seed on purpose when exploring. Do not turn it into a flaky random test.
6. **Do not raise a coverage gate.** ADR 0002 keeps coverage advisory. After the cases above, rerun `npm run hardhat:coverage` and replace the prioritized gaps in `workflow/contract-coverage-baseline.md`. A branch number going up is a side effect, not the goal.

## External audit package, after the tests

Prepare this only when the remaining test items are in. Scope, in this order:

1. Assurance contracts and reimbursement: conservation, refunds, success lock, claim wait.
2. Delegatable notes and recurring pledges: who can pull tokens, and what happens when a pull fails.
3. Content funding escrow and creator veto: separator injection, frozen deadlines, fee-on-transfer. Several of these were fixed in the 2026-12-03 internal review. The auditor should re-check the fixes, not rediscover the old code.
4. Sponsored gas: both tanks, both paymaster faces, `GasTankFunder`, EntryPoint deposits. Hand them [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md) as the settlement rule. They should check that a bundle cannot charge more than the reserved quotes, not treat that as an open product question.

Hand them `workflow/reviews/smart-contract-audit-2026-03-21.md`, this plan, the threat notes in `workflow/security-recoverability.md`, and a bytecode-match of whatever is deployed. An internal AI audit is the pre-read, not the audit.

Out of scope for that engagement: UI, indexer, AI services, and faucet tokens (`FreeERC20`, `FreeERC1155`).

## Done when

- The remaining test items above exist and pass under `npm run hardhat:test:raw`.
- The coverage baseline file names whatever branch gaps are still open, instead of the 2026-07-24 list.
- Mainnet deposits are still blocked until the external audit exists. ADR 0032 already closed the gas-tank accounting decision. This plan does not clear the audit gate.
