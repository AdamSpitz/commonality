# Adversarial contract testing, then a scoped external audit

This is the higher-leverage path before mainnet deposits. It is not a coverage-percentage chase. Line coverage on production contracts is already about 94% (branch coverage about 70%; see [contract-coverage-baseline.md](./contract-coverage-baseline.md)). The holes are decision paths on contracts that spend other people's money, missing written invariants, and the lack of an outside signature on the threat model.

Do the test work in this repo. Do not hire or contact an auditor from this plan. The audit section is a package to prepare, not a task to start.

The bar for "awesome" is: an auditor's notebook is already filled in. Every money-moving rule has a named regression, an illegal-caller test, and a conservation check after a multi-step sequence. Findings we already fixed cannot regress without a test going red. Choices we are keeping are written down as accepted risk, so they are not rediscovered as bugs.

## Why this, not more tests everywhere

Campaign accounting already has property checks, a seeded conservation walk, a large security-regression file, and integration tests through the indexer. Sponsored gas and receipt claim/transfer are thinner. Those are paths a stranger can use to pull ETH, to keep pulling a pledger's tokens, or to move a receipt the market still owes someone.

Known product blockers stay blockers. Tests do not close them:

- A funded enrollment still cannot be taken, but the enrollment and account-implementation rules are not a Sybil budget.
- The 2-of-3 Safe and the two-speed verifier lever in [security-recoverability.md](./security-recoverability.md) are governance work, not missing unit tests.
- Mainnet must use a real stablecoin, not `PremintingERC20`. Infinite mint is an owner power on the test token only.

Gas-tank settlement is not an open decision. [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md) is the rule: validation reserves `maxCost` or reverts, so a later operation in the same bundle cannot spend that balance again, and `postOp` refunds the unused part of the quote after a fixed buffer. Do not reopen bundle oversubscription or "the sponsor pays `maxCost`" as a product choice.

## Already in the tree (do not redo)

As of the 2026-12-08 baseline, these are done and passing under `npm run hardhat:test:raw`:

- Deployer gas tank rejections with unchanged tank, face deposit, and wallet usage: cap equality versus cap+1, a second UserOp in the same window, malformed calldata, call value, a missing primary action, a below-minimum contribution, an unregistered face, and a refund whose holder does not own the ids.
- Statement gas tank: replacement only when the current sponsor balance is zero; unset or de-allowlisted codehash rejected; `setApprovalForAll` only to the sponsored receipt token.
- `GasTankFunder`: slippage, expiry, zero output, a rejecting tank, and a failed WETH unwrap revert without crediting the tank. No Uniswap fork.
- Recurring pledges: creation rejections, exact due boundary, failed execution does not advance `lastExecuted` or pull tokens, seeded conservation of wallet plus notes plus unspent allowance, and `updateSpendPolicy` does not rewrite a note already minted. Notes have no replace function. Do not invent one.
- December 2026 remediations (separator injection, funded third-party expiry, fee caps, receipt push-back, escrow deposits closed, veto epoch, `maxCost` debit, codehash allowlist, face vault binding) have regression coverage in the content, gas-tank, and verifier suites. The job below is to name them in one index, not to re-derive the fixes.

`npm run hardhat:coverage` can fail five cases that pass under `npm run hardhat:test:raw`: `GasTankSettlementInvariant` ("Deployer: two sponsors, shared bundle"), the three seeded gas grammars, and the EIP-170 size check. The fee failures are an unrecognized EntryPoint `AA33` caused by coverage instrumentation. The size failure is the same instrumentation inflating `DelegatableNotes` past 24576 bytes. Do not treat any of the five as a product regression. Do not weaken the assertions, skip the tests, or mark them expected so the coverage command looks green.

## How an auditor reads a suite

They do not read the coverage percentage. They pick a contract that holds value and ask:

1. What is the conservation equation, and which test fails if a wei appears or disappears?
2. Which stored stage allows this call, and which stages revert?
3. What can the owner do, and what can the owner not steal?
4. What happens if the other contract lies (market, registry, condition, token, account)?
5. What happens at the boundary timestamp, and one second on either side?
6. Can a callback entered from this call move value twice?
7. Is yesterday's bug still dead?

Each item below is one of those questions, with the file to extend. Prefer extending an existing test file over a new framework. Stay on Hardhat. A second runner (Foundry) would duplicate deployment fixtures for a kind of search we can do with committed seeds.

## 1. Write the equations where the code is

The reimbursement balance argument is true and not visible. Money from reimbursers never enters `pot`. In the Released stage the pot pays unreimbursed scout shares, plus reimbursers' principal, plus donors' principal, and those three sum to `pot`. Reimburser funds sit outside `pot` and are what scouts withdraw. Source: [simplification review, 2026-12-08](./reviews/smart-contract-simplification-2026-12-08.md).

When adding the property test, put that equation in a short comment at the top of the assurance/reimbursement contract. Same for two other equations that are currently only in ADRs and tests:

- Notes: for each payment token, donor wallets + note balances + market-pulled amounts (and unspent allowance, in the pledge walk) account for every unit. Residuals stay on the source note.
- Gas: the sum of sponsor debits equals face deposits reserved plus owner-withdrawable surplus. Surplus cannot be drawn from `totalTankBalance`. A second op in a bundle cannot spend a balance already reserved at `maxCost`.

Do not refactor the assurance flags into a `Stage` enum as part of this plan. That is a behavior-preserving rewrite and a separate decision. Tests should pin the current flag combinations so a later rewrite has a spec.

## 2. One seeded action grammar per money system

Copy the style of `hardhat/test/AccountingConservationFuzz.test.js`: a fixed seed, a few dozen steps, assert the equation after every step. Not a flaky random test. Change the seed on purpose when exploring.

Add grammars, each as its own `it` with a committed seed, under the existing test files (or `hardhat/test/properties/` if a file would pass ~500 lines):

| System | Actions to mix | Equation checked after every step |
| --- | --- | --- |
| Assurance + reimbursement | scout buy, normal donate, forgo, reimburse, refund, claim, refuse, withdraw reimbursement, warp across deadline and claim window | Contract token balance ≥ pot + unreimbursed scout claims + unwithdrawn reimburser float. No action succeeds outside its stage. |
| Delegatable notes | deposit, delegate, revoke, schedule spend, warp, execute, cancel schedule, reclaim | Per-token conservation. A scheduled deadline does not move because a fine list or payout address changed later. |
| Recurring pledges | already sketched; keep it, add a second seed | Wallet + notes + unspent allowance. |
| Content funding | third-party create, buy, veto, refuse, claim, refund, release, warp | Payment-token conservation per campaign. A funded unlocked campaign fails at the deadline. A locked success stays locked. |
| Prospective receipts | materialize, transfer, attempt burn, claim, rotate payout, refuse | Burn reverts before success. Claim pays the current registry payout, not the creation-time recipient. |
| Sponsored gas | fund tank, submit priced UserOp, second op in the same bundle, reverting primary action, `postOp` refund, `withdrawSurplus` | Reserved `maxCost` is not reusable. Surplus excludes `totalTankBalance`. A reverting or zero-value refund is not sponsor-worthy. |

Run at least three committed seeds per system (the current one, plus two that previously failed during exploration and were kept). Document the seed and what it is there to catch in a one-line comment. An env var may run extra seeds locally; CI runs only the committed ones.

That is the substitute for a Foundry invariant campaign. If a later seed keeps finding real bugs, then consider a Foundry harness for that one system. Do not start there.

## 3. Finding index

Add a table at the bottom of this file, or in `workflow/contract-finding-index.md` if the table exceeds ~40 rows, mapping each confirmed finding in [smart-contract-audit-2026-03-21.md](./reviews/smart-contract-audit-2026-03-21.md) to the test name that fails if the fix is reverted. Include the retracted scout-checkpoint P0, with the test that would break if someone "fixed" it by treating every zero checkpoint as `SCALE`.

A finding with no test name is still open work, even if the code looks fixed.

## 4. Remaining branch holes (money first)

These are the gaps the coverage baseline still names. Pair every rejection with a balance assertion.

1. **Deployer gas tank.** Duplicate refund ids (`DeployerGasTank` around the refund-id uniqueness check). Owner deposit helpers: `rebalanceFaceDeposits`, `topUpFace` to a non-face. Stranger cannot call them; owner can, and a bad target does not move user funds.
2. **Statement gas tank.** Owner deposit helpers, and a belief batch that never sees the anchor. Sponsorship requires `BELIEVES` and the same sponsor as the anchor; a batch that omits the anchor reverts and does not debit.
3. **v0.6 faces.** `DeployerGasTankPaymasterV06` and `StatementGasTankPaymasterV06` are the thin files (about 25% / 17% branch on the statement face). They must enforce the same policy as v0.7: fee cap (100 gwei max, 2 gwei priority, priority ≤ max), codehash allowlist, no ETH value, registered vault, `maxCost` reserved or revert, `postOp` buffer refund per ADR 0032. One real EntryPoint v0.6 bundle with two sponsors, not only a mocked validator. This is the remaining ADR 0032 check.
4. **Notes.** `cancelScheduledSpend` authorization (`DelegatableNotes` around the 537–538 branches) and the direct-spend guard (around 717). Wrong caller reverts; the note's token balance is unchanged.
5. **Content receipts.** `MaterializedContentTokens` and `ProspectiveContentTokens` claim authorization and transfer boundaries. Holder cannot push a receipt to the market. Only the registered bridge moves receipts, and only when it is `from` or `to`. Burn reverts until the bound outcome reports success. The unused base `_update` is looser; production factories deploy clones, so the test must run against a factory clone, not the implementation.

## 5. Cross-cutting cases auditors write without being asked

Add these once, in `SecurityRegression.test.js` or the subsystem file if the fixture already lives there. Each is one test, not a framework.

**Access control.** For every `onlyOwner` function on a contract that can redirect funds (`BeneficiaryVerifier.setTrustedVerifier`, registry `setVerifier`, notes factory authorization, `ProspectiveContentTokens.setPrimaryMarket`, gas-tank owner helpers), a stranger's call reverts and storage is unchanged. Then one test that shows the owner power is real: a malicious trusted verifier can redirect escrow that was deposited under the previous verifier. That is the indirect drain in [security-recoverability.md](./security-recoverability.md). The test documents the lever; it does not pretend the lever is gone.

**Lying counterparties.**

- A market not deployed by a currently authorized factory, or whose `beneficiaryRegistry` does not match the route registry, does not get the fast classification. Claim-later and self-recipient routes keep the standing delay.
- A fixed-controller create whose named beneficiary payout is not the requested recipient reverts. `createDirect` still works for a wallet.
- A condition that returns success after it has already returned failure does not reopen a terminal failure.
- A payment token that withholds a fee on transfer cannot be used to open a new escrow (`DepositsClosed`). Do not add a general fee-on-transfer mode.

**Time.** For one assurance campaign, one creator campaign, and one note schedule: call at `deadline - 1`, `deadline`, and `deadline + 1`. Success locked before expiry stays final. An unlocked funded third-party campaign fails at the deadline. A note's executable time is the deadline stored at schedule time, not a live fine-list lookup.

**Reentrancy, beyond the receiver we already have.** Keep the malicious ERC-1155 receiver tests. Add one ETH-receiving recipient that reenters `claim` or `withdraw` from `receive()`. Add one token with an ERC-20 callback only if a production path actually calls an untrusted token hook; otherwise record "no ERC-777 / callback token is supported" as an assumption and reject unknown tokens in the test by using only the premint token.

**Clone initialization.** The implementation behind a factory clone cannot be initialized by an attacker, and a second `initialize` on a clone reverts. Same-transaction initialization stays the supported path.

**Signatures (claim tickets).** Replay of a used ticket reverts. A ticket for another chain id, another contract, or a destination that has not consented reverts. Domain separator includes the chain id.

**Rounding.** A sequence of small reimbursements and a non-divisible share leaves dust in the contract, attributed to the residual rule (stays on the source note / in the contract), and never pays the dust to a later caller who did not earn it.

**Front-running that should revert.** Price set after a buyer has submitted is not our problem (public mempool). These must revert or no-op: buying a receipt the seller no longer holds; refunding after success is locked; sponsoring an op whose account codehash was removed after the UserOp was signed but before inclusion; replacing a statement enrollment that still has a sponsor balance.

**Grief, bounded.** A batch at the documented maximum succeeds. One past the maximum reverts without partial writes. Do not treat "100 items fit" as a griefing proof. Name the maximum in the test. Unbounded attacker-controlled loops on a money path are a finding, not a gas snapshot.

**Paymaster validation rules.** ERC-7562 forbids `GASPRICE`, `BASEFEE`, and several other opcodes in validation. The fee policy must stay a constant bound, not a comparison with `tx.gasprice`. Add a small script or Slither detector that fails if a paymaster validation function references those opcodes. Do not weaken the detector to get green.

**Size headroom.** A Hardhat test or script asserts runtime size under EIP-170 for the contracts that were near the limit in the December review (notes, prospective deployment helper, creator factory, fixed-controller factory, route verifier). Failing the build when notes grow past the recorded headroom is the point.

## 6. Accepted risk register

Write this as a section of the finding index, titled so an auditor can skip them. Each line is a product choice, not an untested branch.

- Verified-identity projects skip `claimWithdrawableAt`. `IdentityHeldProceeds.claim` waits only when `fixedPayout == address(0)`. Do not flip this in a test "fix."
- Empty codehash allowlist sponsors nobody. Setting the real hashes is an operator step before a tank holds ETH.
- A funded statement enrollment cannot be seized. That is mitigation, not a Sybil budget.
- Fee caps limit attacker-chosen prices. They do not make arbitrary sponsorship safe, and they must not read `tx.gasprice` during validation.
- Bulletin-board contracts attribute actions to `msg.sender` and hold no ETH. Low test depth there is acceptable.
- `FreeERC20`, `FreeERC1155`, and `ReputationPointsToken` are out of the mainnet money review.
- Contracts are not upgradeable and not pausable. Owner compromise is a redeploy, which is why admin keys must leave this machine. A test cannot close that.
- `delegateWithDelay` may leave `U > T`. That lengthens the fast path; it must not skip it. Pin that with a test, then list it as accepted.
- A market that underpays principal is not a supported pool. The test pins "current pool bytecode pays principal." An arbitrary external market is not in scope unless it is factory-authorized.

## 7. What this plan still does not do

- It does not implement the Safe, the 48-hour timelock, or the immediate verifier-revoke path. Those remain mainnet blockers in [security-recoverability.md](./security-recoverability.md).
- It does not audit the indexer or the UI trust of `beneficiaryId()` and content ids. The contract tests must show the chain rejects the spoof; a client that displays a spoofed id anyway is a separate verifier gap.
- It does not raise a coverage gate. ADR 0002 keeps coverage advisory. After the cases above, rerun `npm run hardhat:coverage` and replace the prioritized gaps in the baseline. A branch number going up is a side effect.
- It does not clear mainnet deposits. The external audit below is still required.

## External audit package, after the tests

Prepare this only when the done-when list is met. Scope, in this order:

1. Assurance contracts and reimbursement: conservation equation, refunds, success lock, claim wait, stage flags.
2. Delegatable notes and recurring pledges: who can pull tokens, and what happens when a pull fails.
3. Content funding escrow and creator veto: separator injection, frozen deadlines, fee-on-transfer, receipt bridge, payout rotation. Several of these were fixed in the 2026-12-03 internal review. The auditor should re-check the fixes, not rediscover the old code.
4. Sponsored gas: both tanks, both paymaster faces, `GasTankFunder`, EntryPoint deposits. Hand them [ADR 0032](../specs/decisions/0032-sponsored-gas-postop-buffer.md) as the settlement rule. They should check that a bundle cannot charge more than the reserved quotes, not treat that as an open product question.
5. The owner levers that can redirect funds, and the accepted-risk register.

Hand them [smart-contract-audit-2026-03-21.md](./reviews/smart-contract-audit-2026-03-21.md), this plan, the finding index, the threat notes in [security-recoverability.md](./security-recoverability.md), and a bytecode-match of whatever is deployed. An internal AI audit is the pre-read, not the audit.

Out of scope for that engagement: UI, indexer, AI services, and faucet tokens (`FreeERC20`, `FreeERC1155`).

## Done when

- Sections 1–5 exist and pass under `npm run hardhat:test:raw`.
- Every confirmed finding in the March 2026 audit maps to a named test, including the retracted P0.
- The coverage baseline names whatever branch gaps are still open, instead of the 2026-12-08 list.
- The accepted-risk register is in the finding index.
- Mainnet deposits are still blocked until the external audit exists.

## Next unchecked item

None in this plan. The external audit package is prepared and must not be started from this file. Mainnet deposits stay blocked until that audit exists.
