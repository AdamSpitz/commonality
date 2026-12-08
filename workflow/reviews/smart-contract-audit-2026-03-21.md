# Smart contract audit (2026-03-21)

Internal AI audit of `hardhat/contracts/`, excluding `contracts/test/`. Not a professional audit. `specs/tech/security.md` still requires one before mainnet.

**Later, not part of this snapshot:** [ADR 0032](../../specs/decisions/0032-sponsored-gas-postop-buffer.md) (2026-12-08) is the gas-tank settlement rule. Validation still reserves `maxCost` or reverts, so a second operation in the same bundle cannot spend that balance. `postOp` now refunds the unused part of the quote after a fixed buffer. Do not treat the "unused gas is not refunded" or "shared-deposit under-debit" rows below as the current rule.

## Revalidation and remediation (2026-12-03)

The original checkpoint P0 is a false positive. The content collision, gated-deadline freeze, unbounded sponsored fees, and delegated-note classification concerns are valid. Changes in this working tree address the following:

| Finding | Revalidation / action |
| --- | --- |
| Scout checkpoint P0 | Incorrect: `_settle(buyer, 0)` sets `h.checkpoint = P[0]` even for an empty position, before `recordPrimaryPurchase` adds shares. No contract change needed. The reimbursement suite exercises first and repeat purchases, failure refunds, partial/full buyout and withdrawals. |
| Content separator injection | Fixed: creator factory requires a supported platform prefix and a nonempty channel component without nested `:` or `/`; suffixes cannot contain the content separator. This checks structural ownership, not platform authenticity. |
| Funded third-party campaign never fails | Fixed: an unlocked `CancellableCondition` expires at its base condition's deadline even if funded. Expiry blocks later success; success locked before expiry stays final. Regression covers full funding, refund, content release and attempted late revival. |
| Sponsored fees | Mitigated in all four faces: maximum fee 100 gwei, priority fee 2 gwei, and priority cannot exceed maximum. Fees are bounded, **not** evidence that arbitrary sponsorship is safe. Account implementation trust, gas budgets and accounting below remain production blockers. |
| Reverting/empty sponsored refunds | Refund policy now requires project failure, positive quoted value, nonempty matching arrays, positive counts, unique ids and sufficient holder receipts. This is a validation check, not an execution guarantee: concurrent operations and arbitrary account implementations still need addressing. |
| Fine-listed beneficiary spoof | Fixed: fast classification requires a market deployed by a currently authorized factory whose immutable `beneficiaryRegistry` matches the route registry. Claim-later/self-recipient routes always retain the standing delay, even if that registry reports the market as its payout. A stateless helper preserves the notes contract's EIP-170 size budget. |
| Fixed-controller beneficiary spoof | Fixed: factory creation now checks that the named beneficiary's current registry payout equals the requested recipient. Direct wallet projects continue through `createDirect`. |
| Prospective payout frozen at creation | Fixed: prospective rounds now use `IdentityHeldProceeds`, resolving current registry payout for claim/refuse and applying the existing claim wait and per-project reclaim lifecycle, consistent with ADR 0015. `withdraw()` now reverts; callers use `claim()`. |
| Face owner withdrawal / wrong vault | Fixed: v0.7 faces use a vault-specific base without an owner deposit-withdrawal function; owner stake management remains separate. Both vaults require a registered face's `vault()` to point back to them. |
| Substack namespace mismatch | Fixed for newly created creator contracts: Substack content uses `/`, matching prospective materialization and the canonicalization spec. Existing registered ids are not migrated. |

The gas fee policy deliberately does not compare with `tx.gasprice` or `block.basefee`: those opcodes are forbidden during paymaster validation by [ERC-7562](https://ercs.ethereum.org/ERCS/erc-7562#opcode-rules). Hard bounds limit attacker-selected fee exposure; they do not eliminate sponsorship abuse or cross-sponsor subsidy.

Deadline behavior is intentionally terminal. The default third-party maximum duration and creator veto window are both seven days: a channel first controlled after campaign creation cannot complete that veto window before such a deadline. It refunds instead. Tests that need a successful newly controlled channel explicitly configure a longer maximum duration and deadline. Success can be noted/locked permissionlessly before expiry once the gate opens.

## Second remediation pass (2026-12-03, `43e1c601`)

| Finding | Action |
| --- | --- |
| Receipt push-back / burn while pending | Fixed on factory clones: a holder cannot push a receipt to the market; only the registered bridge can move receipts, and only when it is `from` or `to`. Burns revert until the bound outcome reports success. Factories set that outcome and mark the market as the bridge. |
| Escrow fee-on-transfer insolvency | Closed for new money: `BeneficiaryEscrow.deposit` always reverts `DepositsClosed`. Already recorded balances can still be withdrawn by the current payout after the claim wait. |
| Veto window reset by `releaseBeneficiaryControl` | Fixed: releasing control still clears the live `controlTakenAt`, but each take appends a control epoch. A third-party contract's window anchors to the first epoch at or after that contract's creation, not to a later retake of an older window. |
| Shared-deposit under-debit | Fixed: validation now reverts unless the sponsor balance covers `maxCost`, then debits that amount before the op runs. It no longer clamps a second op and lets EntryPoint take the full cost anyway. |
| Untrusted account implementation | Mitigated: both tanks reject a sender whose `codehash` is unset or not on the owner allowlist, so undeployed `initCode` and arbitrary `execute` implementations are not sponsored. The allowlist is empty until the owner sets it. |
| Statement enrollment squat | Mitigated: the sponsor can `release` their own id, and a nonempty enrollment can be replaced only while the current sponsor's tank balance is zero. A funded enrollment still cannot be taken. |
| `setApprovalForAll` on any target | Fixed: the approval target must be the receipt token of the sponsored primary action. |
| Face owner `withdrawTo` | Fixed on current faces: they do not inherit `BasePaymaster.withdrawTo`. Deposit release goes only to the bound vault. Owner `withdrawSurplus` can take ETH that is not part of `totalTankBalance`. |
| Unused sponsored gas | Not refunded to the sponsor. Validation debits `maxCost` and returns empty context, so `postOp` does not reconcile `actualGasCost`. The difference becomes owner-withdrawable surplus. That stops the face deposit from silently eating the next sponsor, but the sponsor still pays the quoted maximum. |

Verified fixed-wallet projects still skip `claimWithdrawableAt`. That exemption is unchanged on purpose: `IdentityHeldProceeds.claim` applies the wait only when `fixedPayout == address(0)`. Do not flip it without a product decision. Direct fixed-wallet creation remains `createDirect` and is not a registry route.

This file does not replace an external audit or verify deployed bytecode. Every fix above needs a new deployment; no network deployment was performed. Before a tank holds real ETH, set the allowed wallet code hashes and measure the per-wallet cap (`TODO.md`). A cap of zero still disables the window.

Validation: full Hardhat suite passed (624 tests), followed by the complete content suite with an additional locked-success-after-expiry regression (87 tests). SDK tests passed (689 Mocha tests plus 8 Node tests), SDK TypeScript build passed, and Solidity lint reported zero errors (warnings remain). SDK ABIs were synchronized. Deployment runtime sizes checked: notes 24,155 bytes; route verifier 1,206; creator factory 14,712; prospective round deployment helper 24,463; fixed-controller factory 16,190. All fit EIP-170's 24,576-byte limit, but the prospective helper has only 113 bytes of headroom.

Four read-only reviewers covered delegation notes, individual-project assurance, content funding, and sponsored gas plus identity/bulletin-board contracts. The author spot-checked the P0 claims and the notes classification path against source. Other findings are the reviewers' and were not re-executed.

Merge verdict from every lane: **block** on the P0s before treating these contracts as fund-safe.

## Confirmed in source

### Retracted P0 — Scout checkpoints are never initialized

The original report missed the unconditional checkpoint assignment inside `_settle`. On the first purchase `_pending` returns zero for the empty position, then `_settle` writes `P[0]` before shares are added. On repeat purchases it first settles accrued reimbursements. The proposed extra initialization is unnecessary, and treating every zero checkpoint as `SCALE` would break legitimate full-buyout positions. No reproduction supports this finding.

### P0 — Content-id separator injection seizes a slot and can freeze funds

`_buildContentId` is `string.concat(channelCanonicalId, contentIdSeparator, contentSuffix)` (`CreatorAssuranceContractFactory.sol:527-534`). A suffix may contain the separator. On a `:` factory, `channelCanonicalId = "twitter"` and `contentSuffix = "uid:<aliceUid>:<tweetId>"` hash to Alice's real id. Same split for `youtube:channel:…`.

Third-party creation does not require the caller to own that channel (`:368-387`). Veto authority is the contract's channel, not Alice's (`CreatorAssuranceVeto.sol:57-68`), so Alice cannot cancel it. If the attacker then buys up to `threshold` (the creation check only compares threshold to the initial purchase), `ValueThresholdCondition.hasFailed` stays false and `CancellableCondition.hasFailed` stays false unless that fake channel cancels. The success gate never opens for an unclaimed fake channel. Refunds, `refuse`, and `releaseContentOnFailure` stay unreachable. Indexers will show the spoofed id as Alice's content.

Smallest fix: reject any suffix containing the separator, require a platform-shaped channel id, and make a funded third-party condition fail at the deadline when success is not locked, as `WorkFundingCondition.sol:104-106` already does.

### P0 — Sponsored-gas tanks can be drained at an attacker-chosen gas price

Neither paymaster face caps `maxFeePerGas` / `maxPriorityFeePerGas` (`DeployerGasTankPaymaster.sol:31-36` and the v0.6 / statement faces). EntryPoint pays the `handleOps` beneficiary from the paymaster deposit at the UserOp price, not `tx.gasprice`. `replenishFaceDeposits()` is permissionless and refills that deposit from the shared vault.

A reverting `refundERC1155` or `buyERC1155` still passes policy and is still paid: refunds are a primary action with no minimum and no success check (`DeployerGasTank.sol:281`); buys only quote `erc1155TotalCost`. Live projects revert refunds, but validation has already succeeded, so the tank still pays. `initCode` is not inspected, so account deployment is sponsored too. Per-wallet caps do not stop this: `0` disables them, and a new sender resets the window.

Loop: sponsored op priced so `maxCost` equals the face float, collect the payment, replenish, repeat until `tankBalance` is gone. This is only money if a tank actually holds ETH.

Smallest fix: reject UserOps above a bounded fee in both faces, and stop treating failing or zero-value refunds as sponsor-worthy.

### P1 — Fine-listed payee can be spoofed; a delegated note skips its standing delay

Confirmed mechanism, not a full execution trace. `_classification` and `_route` (`DelegatableNotes.sol:1094-1125`) trust `beneficiaryId()`, `recipient()`, and `proceedsRegistry()` from the market, then accept any registry whose `payoutAddress` equals `recipient`. `createBeneficiaryAssuranceContract` is public, lets the caller pick the registry, and marks the new market authorized (`ProjectFactory.sol:164-175`). `BeneficiaryAssuranceContract.recipient()` is the market itself. Claim payout is whatever that registry returns (`IdentityHeldProceeds.sol:51-60`), not an immutable wallet.

Sketch: donor fine-lists Alice with `U = 0` and delegates to Bob. Attacker deploys a beneficiary market whose registry returns the market address when the notes contract asks, and the attacker's wallet when the market claims. The spend is classified unsuspicious, so `purchaseFromPrimaryMarket` pays immediately and the donor cannot cancel. Attacker flips a condition they set and `claim()` sends the pot to themselves. The same shortcut shortens an already scheduled deadline via `effectivePendingSpendDeadline`. Fixed-controller markets are not this bug: their factory pins the registry.

Smallest fix: classification must require a pinned registry and must reject self-recipient (claim-later) routes.

## Reported, not re-traced

### Individual projects

- **P1, still open by decision.** Verified-identity projects skip the namespace claim wait. `IdentityHeldProceeds.claim` applies `claimWithdrawableAt` only when `fixedPayout == address(0)`. Left unchanged in both remediation passes.
- **P1, fixed.** `FixedControllerFactory.create` now requires the named beneficiary's current registry payout to equal `recipient`. Direct wallets still use `createDirect`.
- **P2, fixed on clones.** Factory receipt clones reject a holder push to the market. See the second remediation pass. The unused base `_update` is looser; production factories deploy clones.

### Content funding

- **P1.** The same non-terminal gate freezes a legitimate third-party campaign. After the deadline, progress at or above threshold is neither success nor failure (`CancellableCondition.sol:102-112`). Buyers cannot refund. `ContentRegistry.sol:253-255` will not release the id. An unclaimed channel has no one who can refuse, veto, or claim.
- **P1.** Prospective-round payout is frozen at creation. `ProspectiveContentRoundFactory.sol:105` passes `msg.sender` as the immutable recipient. `rotatePayoutAddress` does not retarget it. ADR 0015 rejects freezing the payout at creation. Creator contracts already resolve the registry at claim time.
- **P2, fixed.** The veto window anchors to the first control epoch on or after the contract exists. Releasing control no longer reopens an already elapsed window for that contract.
- **P2, fixed.** Creator-factory clones set `receiptOutcome` and revert burns until that outcome has succeeded.
- **P2, closed for new deposits.** `BeneficiaryEscrow.deposit` reverts `DepositsClosed`. Historical balances remain withdrawable.
- **P2.** Substack ids are not one namespace. The creator factory separator is deployment-wide (`:`). Prospective materialization uses `/` for `substack:` (`ProspectiveContentRoundFactory.sol:150-153`). Both write the same `ContentRegistry`.

### Sponsored gas and identity

- **P1, mitigated.** Sponsorship requires an owner-allowed account `codehash`. An empty allowlist sponsors nobody. Arbitrary `execute` bytecode is no longer enough. Setting the real hashes is still an operator step, not a contract gap.
- **P1, fixed.** Validation debits `maxCost` or reverts. It does not clamp a second op.
- **P1, closed by ADR 0032.** At this snapshot, `postOp` did not refund unused gas. That is no longer the rule: see the note at the top of this file.
- **P1, fixed.** Current faces have no owner `withdrawTo`. `addPaymasterFace` requires `face.vault() == this`. `withdrawSurplus` cannot spend `totalTankBalance`.
- **P1, mitigated.** A statement sponsor can release their id. Replacement of someone else's id requires that sponsor's tank to be empty. A funded enrollment cannot be seized.
- **P2, fixed.** `setApprovalForAll` must target the receipt token of the sponsored primary action.

Bulletin-board contracts (`Beliefs`, `Implications`, `PublishedData`, `TrustRegistry`, `NudgePublications`, `SuggestedNames`, `AccountAssertions`, `AlignmentAttestations`, `MutableRefUpdater`) attribute actions to `msg.sender` and hold no ETH. `BeneficiaryIdentity` does not custody funds; claim replay is nonce-gated. No findings there.

## What looked sound

- Notes: one-hop chain checks, root-only reclaim/revoke/replace, shared reentrancy guard on fund-moving paths. Pool splits keep residuals on the source note. v2 purchases happen only while `P == SCALE`, so per-note checkpoints match the pool's scout position for an honest market. `NoteIntent` holds no funds.
- Projects: standard wiring wraps the base condition in `WorkFundingCondition` and sets it once. Ticket redemption is domain-separated, single-use, and needs both a transit signature and destination consent. Clone initialization is same-transaction. Fund entry points are `nonReentrant`. Recipient `claim()` pays `pot` only.
- Content: creator-contract proceeds resolve the registry payout at claim time, so a payout rotation cannot be replaced by a new identity proof. Buy, refund, claim, and veto money paths are `nonReentrant` or checks-effects-interactions. Prospective receipt burns are blocked until success.
- Gas: paymaster faces only accept their EntryPoint. Sponsored calls cannot carry ETH. Statement sponsorship requires `BELIEVES` and the same sponsor as the anchor. `GasTankFunder` is `nonReentrant` and does not touch assurance balances.

## Residual risk

- Other note exits look consistent against the current v2 pool, assuming factory-authorized markets, no fee-on-transfer tokens, and `SCALE = 1e76`. A market that underpays principal is accepted and the note is marked redeemed; that is not reachable on the current pool bytecode.
- `delegateWithDelay` does not clamp `U` to the new delay, so `U` can exceed `T`. That lengthens the fast path; it does not skip it.
- This pass did not fuzz, did not diff deployed bytecode, and did not review the indexer or UI trust of `beneficiaryId()` / content ids. Those clients are part of the P1 spoof and the content-id seizure.
