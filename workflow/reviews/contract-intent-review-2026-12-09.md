# Contract intent review triage (2026-12-09)

Triage of the first composite run of the `review.security.contract-intent` verifier check (an LLM reviews each contract group in `hardhat/contracts/`). Results are stored in `verifier/results/review.security.contract-intent/` (runs at 21:08Z and 21:22Z). Each part's full report is in `verifier/artifacts/review.security.contract-intent/<run>/parts/<hash>/report.md`.

**How to use this file:** take one item per fresh LLM session. Check the claim against the code first; the reviewer can be wrong. Either fix it (with a test that fails if the fix is reverted; see [contract-finding-index.md](../contract-finding-index.md)) or record the intent as a comment in the contract, since the contract source is all the reviewer reads. Then tick the item off here.

"Confirmed" means a human-guided session looked at the code and the claim holds. "Unverified" means only the reviewer has claimed it.

## A. Problems with the check itself

- [x] **Errored parts are skipped instead of retried.** On the 21:08 run `utils` was "skipped: This part needs a current result" and `published-data` errored. On the 21:22 run `utils` ran, but `published-data` was skipped with the same message even though its fingerprint had not changed. As a result, `published-data` has never been reviewed. Fixed in the verifier harness (`src/composite.ts`): a requested subset still reuses matching pass/fail/uncertain evidence, but a part with no reusable verdict is run instead of recorded as skipped. `published-data` itself still needs a review run.
- [x] **The model thinks it has tools.** The `published-data` error was "LLM response did not contain a JSON object". The raw response shows grok-4.7 saying "The tools aren't listed but I typically have read/bash. Let me try." and then stopping. The contract-review prompt now says there are no tools and that every source file is already included. If the reply still has no JSON object, the check rewrites the prompt with that reminder and asks once more. `published-data` itself still needs a review run.
- [x] Minor: reused parts point to `runId` 2026-12-09T20-35-39.497Z-acd3879c, which has no results file. Their artifacts were copied into the current run, so nothing is broken, but it is hard to trace where a result came from. The results file is actually still there; the real gap was provenance. A reused part now keeps `executedRunId` (the run that produced the verdict) and sets `result.runId` to the current run, which is where the copied artifacts live.

## B. Fix (confirmed)

- [x] **individual-projects: `refuse()` ignores the claim waiting period.** `IdentityHeldProceeds.refuse` did not check `claimWithdrawableAt`, but `claim` did. A newly rotated payout could refuse immediately, which cannot be undone. Registry-resolved payouts now use the same gate. Test: `ProjectFactory` "blocks a rotated registry payout from refusing during the claim waiting period".
- [x] **utils: the base `PremintingERC1155` bridge rule is weaker than the clone's.** The base allowed a transfer if from, to, or the caller was a bridge. It now uses the clone's rule: the caller must be the bridge and must be from or to. `CreatorAssuranceContractFactory` deploys clones, which already had this rule; direct deployments and any subclass that does not override `_update` use the base. Test: `PremintingERC1155` "Should reject a transfer unless the caller is the bridge and is from or to".
- [x] **sponsored-gas: only the call-type byte of the ERC-7579 mode is checked.** `AccountCallDecoder` now accepts only the canonical single and batch mode words (exec type, selector, and payload must be zero). Test: `DeployerGasTank` "rejects a Kernel mode that is not the canonical single or batch word". A shared proxy codehash still does not pin the implementation: paymaster validation cannot read account storage (ERC-7562), so that limit is recorded on `SponsoredAccounts` rather than faked with a forbidden read. The owner must allowlist only code whose `execute` path is this decode.
- [x] **content-funding: control-epoch loop grows forever.** `BeneficiaryRegistry` no longer scans control epochs. `CreatorAssuranceVeto` stores `controlEpochCount` at registration and reads that epoch's start. A later retake does not move an existing window. Test: `ContentFunding` "pins the control epoch so later retakes do not extend the veto scan or the window".

## C. Probably fix (unverified)

- [x] **content-funding: prospective content IDs can collide with another channel.** Confirmed. `twitter:uid:1` + `2:post` hashed to the same id as `twitter:uid:1:2` + `post`. `CanonicalContentId` is now the shared rule: a supported prefix plus a component with no `:` or `/`, and a suffix that does not contain the inserted separator. Test: `Prospective content funding` "rejects a channel or suffix that would collide with another channel's content id".
- [x] **delegation: deleting a note leaves `pendingSpends` behind.** Confirmed. A receipt can be scheduled (its share count priced to match), then refund or redeem deletes the note and used to leave the schedule, which could no longer be cancelled. `_deleteNote` now clears it. Test: `DelegatableNotes - Refund Into Note` "clears a scheduled spend when a refund deletes the receipt".
- [x] **delegation: refund and redeem don't prove the assets moved.** Confirmed the important part: `claimableReimbursement` subtracted without saturating, so a drop in the market's earnings view reverted and blocked principal redeem. It now saturates at zero. `refundIntoNote` now requires the receipt balance to fall by the refunded count. Redeem adds the two cash deltas only when both legs report the same payment token. A zero cash payout still closes the receipt: a fully reimbursed share redeems for nothing, and an authorized market that owes principal and pays nothing is not a supported pool. Tests: `DelegatableNotes receipt settlement`.
- [x] **individual-projects: refuse-after-success keeps work IDs reserved forever.** Confirmed. `_refuse` still releases the pot and `hasSucceeded()` stays true, but it now sets `proceedsRefused`. The registry frees that reservation without reopening receipt refunds. An expired claim window does not set the flag. Test: `beneficiary-scoped work funding` "frees a work id after the recipient refuses a successful pot, but not after an unclaimed window expires".
- [x] **content-funding: veto window length is not fixed at registration.** Confirmed. The window starts at the control-epoch anchor, so an absolute deadline cannot be stored at registration, but the length can. Registration now stores `vetoWindowDuration` for that contract. A later increase does not reopen an expired window. Test: `ContentFunding` "does not reopen an expired veto window when the global duration increases".

## D. Decide the intent, then fix or document

- [x] **individual-projects: ticket work reservations stay under the transit address after redeem.** Confirmed intent, not a bug. Occupancy stays on the transit wallet id so redeem does not free the titles or attach them to the destination's other projects. Authority still moves: only the bound destination can accept, veto, claim, or refuse. Recorded on `workBeneficiaryOf`. Test: `claim tickets` "binds an EOA and then gives only that account work and proceeds authority".
- [ ] **identity: the first claim can pin the wrong namespace hash for good.** `verifyBeneficiary` accepts a raw ID with namespace hash 0. Namespaced derivation has no separator or charset checks. Is the verifier key trusted enough that this is acceptable?
- [ ] **delegation: deposits credit the nominal amount, not the amount received.** This only matters for fee-on-transfer or short-transfer tokens. If only allowlisted standard tokens are possible, say so in the contract (or measure the balance change and revert on mismatch).
- [ ] **utils: the owner is a permanent hub for receipt transfers** (`from == owner() || to == owner()`). Is this intended only for setup?
- [ ] **utils: `PaymentTokenRegistry.disallow` is owner-only, not guardian-fast,** unlike the `Guardable` convention that trust-reducing actions are fast.

## E. Small cleanups and docs

- [ ] **alignment-attestations, statements: events fire without a state change** (attest twice, revoke something absent). Emit only on actual transitions, or document that indexers treat storage as the truth. Also apply the zero-ID checks on remove.
- [ ] **statements: `revokeMosaicSafety` leaves the prompt hash and model ID set.** Clear them.
- [ ] **statements: `Beliefs` accepts `bytes32(0)` statement IDs.** Sibling contracts reject it.
- [ ] **nudger: a `bytes32` field can't hold a full CID.** Document that it stores the raw sha2-256 digest.

`subjectiv` passed.
