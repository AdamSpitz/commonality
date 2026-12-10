# Contract finding index

Maps each confirmed item in [smart-contract-audit-2026-03-21.md](./reviews/smart-contract-audit-2026-03-21.md) to a test that fails if the fix is reverted. A row with no test name is still open.

Mainnet deposits stay blocked until an external audit exists. This index is the pre-read, not that audit.

## Confirmed findings

| Finding | Test that fails if the fix is reverted |
| --- | --- |
| Retracted P0 — scout checkpoint. Treating every zero checkpoint as `SCALE` breaks a full buyout. | `ReimbursementPoolsModel` "pays unreimbursed principal, the reimburser, and donations from a released pot"; `DelegatableNotes.purchase` "redeems each receipt separately, paying unreimbursed principal plus uncollected reimbursement" |
| P0 — content-id separator injection | `ContentFunding` "rejects content separator injection and truncated or nested channel ids" |
| Prospective content-id collision across channels | `Prospective content funding` "rejects a channel or suffix that would collide with another channel's content id" |
| P0 — funded third-party campaign never fails | `ContentFunding` "rejects deadlines with no success timestamp, including after veto configuration changes" |
| P0 — sponsored fees unbounded | `Audit: paymaster fee and deposit boundaries` "rejects inflated fees before spending sponsor funds" (v0.7 and V06, both tanks) |
| P0 — reverting or empty refunds still sponsored | `DeployerGasTank` "rejects a refund whose ids the named holder does not own"; "rejects duplicate refund ids without moving funds" |
| P1 — fine-listed payee spoof skips the standing delay | `Seeded money grammars` "an unauthorized market does not skip a standing delay". A market the notes factory did not deploy reverts `UnauthorizedMarket` and does not move the note. A nonzero delay still forces `SpendMustBeScheduled` on an authorized market (`DelegatableNotes waiting period`). |
| P1 — fixed-controller beneficiary payout must match recipient | `Seeded money grammars` "reverts when the named beneficiary payout is not the recipient, and createDirect still works" |
| P1 — prospective payout frozen at creation | `ProspectiveContentFunding` claim uses the current registry payout |
| P1 — face owner withdrawal / wrong vault | `Audit: paymaster fee and deposit boundaries` "rejects a face attached to a different vault and has no owner deposit withdrawal" |
| P2 — Substack namespace separator | `ProspectiveContentFunding` "uses the canonical platform separator when materializing Substack content" |
| P1 — verified-identity projects skip claim wait | Accepted risk. Do not flip. See register below. |
| P2 — receipt push-back / burn while pending | `ProspectiveContentFunding` "protects refunds while pending, permits failure refunds, and permits success burns without changing reimbursement" |
| P2 — escrow fee-on-transfer | `BeneficiaryEscrow.deposit` reverts `DepositsClosed` (content suite) |
| P2 — veto window reset | `ContentFunding` "Should keep success final once noted, even if the veto window is lengthened" |
| P1 — untrusted account codehash | `StatementGasTank` "rejects an account whose codehash is unset or no longer allowlisted"; deployer suite equivalent |
| Kernel mode checked only on the call-type byte | `DeployerGasTank` "rejects a Kernel mode that is not the canonical single or batch word" |
| Control-epoch scan on veto and success | `ContentFunding` "pins the control epoch so later retakes do not extend the veto scan or the window" |
| Veto window length not fixed at registration | `ContentFunding` "does not reopen an expired veto window when the global duration increases" |
| P1 — second op must not reuse a reserved quote | `GasTankSettlementInvariant` and `GasTankSettlementInvariantV06` "two sponsors, shared bundle…" |
| P1 — unused gas settlement | Closed by ADR 0032. Same settlement tests. Do not treat "sponsor pays maxCost forever" as the rule. |
| P1 — `withdrawSurplus` cannot spend `totalTankBalance` | Gas tank surplus tests; settlement tests assert custody ≥ `totalTankBalance` |
| P1 — funded statement enrollment cannot be seized | `StatementGasTank` "replaces a sponsor only after their tank balance is zero" |
| P2 — `setApprovalForAll` only to the sponsored receipt | `DeployerGasTank` "rejects setApprovalForAll aimed at a token other than the sponsored receipt" |
| Belief batch that omits the anchor | `StatementGasTank` "rejects a belief batch that omits the anchor and does not debit" |
| Owner `topUpFace` to a non-face | `Gas tank real EntryPoint prefunding` top-up rejection; `StatementGasTank` "lets the owner top up a registered face and rejects a stranger or a non-face" |
| `cancelScheduledSpend` authorization | `DelegatableNotes waiting period` "lets only the donor or delegate cancel a scheduled spend, and leaves the balance" |
| Direct spend while a delay is set | `DelegatableNotes waiting period` "spends immediately when the delay is zero and blocks a direct spend when it is not" |
| Claim ticket replay / wrong domain | `ClaimTicket` "rejects a signature from another chain, contract, or competing stolen-code destination"; "accepts an ERC-1271 destination and blocks a callback from claiming or redeeming twice" |
| Deleting a note leaves `pendingSpends` | `DelegatableNotes - Refund Into Note` "clears a scheduled spend when a refund deletes the receipt" |
| Refund/redeem settlement and reimbursement underflow | `DelegatableNotes receipt settlement` "rejects a refund that pays cash without taking the receipt"; "redeems principal after earned reimbursement falls below what was already withdrawn"; "rejects a redeem that adds a second token's balance delta" |
| Refuse after success keeps work IDs reserved | `beneficiary-scoped work funding` "frees a work id after the recipient refuses a successful pot, but not after an unclaimed window expires" |
| Namespaced beneficiary id spelled two ways | `BeneficiaryVerifier` "rejects a namespace spelling that would pin a different hash on the same id" |
| Deposit credits nominal amount, not amount received | `DelegatableNotes - Bug Fixes and Edge Cases` "rejects a deposit that delivers less than the nominal amount" |
| Owner is a permanent receipt-transfer hub | `PremintingERC1155` "Should let the owner hand off inventory they hold, but not pull receipts" |
| Payment token disallow is owner-only | `PaymentTokenRegistry` "lets the guardian disallow a token immediately, but not allow one" |

## Accepted risk register

An auditor can skip these. Each line is a product choice, not an untested branch.

- Verified-identity projects skip `claimWithdrawableAt`. `IdentityHeldProceeds.claim` waits only when `fixedPayout == address(0)`. Do not flip this in a test "fix."
- Empty codehash allowlist sponsors nobody. Setting the real hashes is an operator step before a tank holds ETH.
- A funded statement enrollment cannot be seized. That is mitigation, not a Sybil budget.
- Fee caps limit attacker-chosen prices. They do not make arbitrary sponsorship safe, and they must not read `tx.gasprice` during validation. `ContractSizeAndValidationOpcodes` runs `hardhat/scripts/check-paymaster-validation-opcodes.mjs`.
- Bulletin-board contracts attribute actions to `msg.sender` and hold no ETH. Low test depth there is acceptable.
- `FreeERC20`, `FreeERC1155`, and `ReputationPointsToken` are out of the mainnet money review.
- Contracts are not upgradeable and not pausable. Owner compromise is a redeploy, which is why admin keys must leave this machine. A test cannot close that.
- `delegateWithDelay` may leave `U > T`. That lengthens the fast path; it must not skip it.
- A market that underpays principal is not a supported pool. Current pool bytecode pays principal. An arbitrary external market is not in scope unless it is factory-authorized.
- Ticket work reservations stay under the transit address after redeem. Redeem moves authority, not occupancy. Do not re-register those titles to the destination.
- A social claim stores namespace hash zero, and that hash is permanent. The signature binds the hash, so a namespaced proof cannot skip a waiting period through `verifyBeneficiary`. The trusted verifier must not sign hash zero for an id that should wait. Do not infer a namespace from the raw id.
- No ERC-777 / callback token is supported. Payment tokens are the premint token in tests. Fee-on-transfer cannot open a new escrow (`DepositsClosed`).
- `GasTankSettlementInvariant`, the three seeded gas grammars, and the EIP-170 size check can fail under `hardhat coverage` and pass without instrumentation. The fee failures are EntryPoint `AA33`; the size failure is inflated coverage bytecode. That is not a product regression. Do not weaken the assertions, skip the tests, or mark them expected.

## External audit package

Scope and handoff list: [external-audit-package.md](./external-audit-package.md). Do not hire or contact an auditor from this repo task.
