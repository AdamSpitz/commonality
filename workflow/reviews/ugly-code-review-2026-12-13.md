# Ugly-code review (2026-12-13)

Read-only sweep of production code. Not a security audit and not a diff review. Findings below are the ones worth cleaning up. Long files that are dense on purpose are listed at the end and should be left alone.

Severity: **P1** is a real maintenance hazard or a behavior lie. **P2** is ugly and local.

## Do these first

**Status (2026-12-13):** all P1 items below are fixed. Deviations from the suggested fixes:
- Reimbursement: a failed read is reported as unknown (`projectsWithUnknownReimbursement`, shown in the UI) rather than thrown, so one failed call does not blank the board. The success board drops that project.
- Indexer: Ponder is gone, so `DATABASE_SCHEMA`, `PONDER_EXPERIMENTAL_DB`, and the body-size cap were removed outright. The cache schema is now `INDEXER_PROTOTYPE_SCHEMA` in the blueprint, and the smoke check guards it.
- Escrow: header, unused recipient field, and test titles fixed. The contract itself is still deployed. Removing it entirely is possible (nothing ever deposited) but touches deploy scripts, indexer, SDK, and UI.
- Cause pages: on unpinned links, published fields win over the local copy (as four of the five pages already did). Pinned `@cid` links always show that version.
- Offer/contribution: separate state only; the three forms were not split into components.

### P1. Creator-project loads ask for an event nothing emits

`fetchLazyGivingProjectEvents` filters `CreatorContractCreated` (`sdk/src/utils/eventCacheClient.ts` around line 682). The factory emits `CreatorContractCreatedV2`, and the decoder returns null for the old name. `getAllProjectAddresses` already asks for `V2`. Content-funded projects can still load from `AssuranceContractInitialized`, but with empty creation time, so they sort wrong.

Smallest fix: query `CreatorContractCreatedV2` and share that event-name list with the other readers.

### P1. “Get all” readers stop at a capped page

Without follow mode, the indexer returns the newest `limit` rows (capped at 10,000). Several public readers pass a limit and then fold as if the page were the whole history:

- alignment lifecycle (`sdk/src/subsystems/alignment-attestations/queries.ts`)
- success lifecycle (`sdk/src/subsystems/fundingportals/queries.ts`)
- trust graph (`sdk/src/subsystems/subjectiv/queries.ts`) — last-write-wins, so a trustee whose latest `TrustSet` fell out of the window disappears
- content attestation status (`sdk/src/subsystems/content-funding/queries/attestations.ts`) — never loads `AlignmentRevoked`, and always reports attested

A revocation outside the window leaves an attestation looking active.

Smallest fix: one lifecycle helper that uses the complete/follow fetch for both event names. Do not pass `limit` on a “get all” path.

### P1. A failed reimbursement read is shown as zero owed

`readUnreimbursedForProject` catches every failure and returns `0n` (`sdk/src/subsystems/fundingportals/queries.ts` around 639). The success board does the same: a thrown snapshot becomes outstanding `0`. A failed RPC hides the project and shows nothing owed.

Smallest fix: let the read fail, or omit that project from the totals. Do not turn an error into `0n`.

### P1. Escrow still looks like the payout path

`BeneficiaryEscrow.deposit` always reverts. Nothing else writes balances. The factory still builds an escrow recipient it never reads, and `ContentFunding.test.js` still has tests titled “cumulative escrow withdrawal” and “move funds into escrow” that never deposit or withdraw.

Do not delete `withdraw` or the constructor argument. Deployment still requires a non-zero escrow. Rewrite the header as withdraw-only for already recorded balances, drop the unused recipient assignments, and rename those tests.

### P1. `controlTakenAt` is documented as the veto clock. It is not.

`BeneficiaryRegistry` says content factories use `controlTakenAt` to start veto windows. The live clock is the epoch map. A retake does not move an existing window. Following the comments would restart it, because release clears that timestamp.

Fix the NatSpec. Do not point veto at `controlTakenAt`.

### P1. The hosted indexer is configured by knobs the process does not use

`getActiveChains` and `installHostedRpcGuards` in `indexer/src/indexing/ponderEnv.ts` have no callers. `indexer/start.sh` forces schema `INDEXER_PROTOTYPE_SCHEMA` (default `raw_log`), refuses `DATABASE_SCHEMA`, and overwrites `PONDER_POLL_INTERVAL_MS` with `INDEXER_POLL_INTERVAL_MS` or 12 seconds. `render.yaml.template` still publishes `DATABASE_SCHEMA`, `PONDER_POLL_INTERVAL_MS=4000`, and a body-size cap as if those controlled the cache and the poll. The smoke check treats `ponderEnv.ts` and `DATABASE_SCHEMA` as the live contract.

Smallest fix: delete the dead installer, point the smoke check at `start.sh` and the prototype, and guard `INDEXER_PROTOTYPE_SCHEMA`. Do not reorder the sync loop.

### P1. Beat-memory treats every read failure as an empty file, then overwrites the real one

`services/beat-memory/src/memory.ts` catches all `readFile` and `JSON.parse` errors and returns empty state. The next save writes that state in place. A corrupt file or a transient IO error in the same tick becomes a wipe. The same ~2000-line module also owns LLM fallbacks and search, so the wipe is not obvious.

Smallest fix: treat only a missing file as empty; rethrow parse and IO errors; write via a temp file and rename. Do not split the scoring code until that load/save contract is fixed.

### P1. A pinned cause link shows the local copy

`CauseMediatorPage` bails out of loading if a local cause row exists, and that lookup ignores the version CID. A bookmarked `/cause/:owner/:slug@cid/mediator` link shows the local mediator, not the pinned one. Cause detail does the opposite and prefers published fields.

The same roster fetch is pasted across funding, content, leaderboard, and skills pages, and those copies have already diverged (skills reports a missing roster differently and skips plank texts).

Smallest fix: one `useCauseFromRoute` that always loads the route roster and lets published fields win. Do not put publish or wallet writes in that hook.

### P1. Offer amount and contribution amount are one field

`ProjectRequestDetailPage` has a single `offerAmount` state. The offer form and the contribution form both read and write it, and both are on screen together. Typing a contribution changes the offer that will be published.

Smallest fix: a separate contribution amount, then split the three forms. Do not change the publish calls.

## Worth doing, not urgent

### P2. Receipt transfer rule is copied, and tests hit the unused copy

`PremintingERC1155._update` and `PremintingERC1155Clone._update` repeat the same non-transfer check. Factories mint clones. The tests exercise the base. A fix in the tested function does not apply to project or content receipts.

Extract one allow-check and call it from both. Keep the clone-only burn check.

### P2. Pasted factory entry points and a duplicate delay writer

`ProjectFactory` repeats the same create sequence. The beneficiary paths do not go through `_deployTokenAndAC`, so a check added there misses them. Keep the public selectors; extract private helpers. Do not merge the claim-ticket create into those helpers.

`DelegatableNotes` has two identical delay writers. `_copySpendPolicy` takes an address and ignores it. Make it call `_setDelay` and delete the second writer. Do not split mint, schedule, and execute.

### P2. Gas-tank window math is copied

Wallet-cap and refund helpers in `DeployerGasTank` and `StatementGasTank` match except for a parameter name. A window-boundary fix in one tank will not hit the other. Extract only that shared math. Leave the sponsored-call checks alone.

### P2. Two more SDK readers that already disagree with their siblings

- `getAllAlignedProjectsForCause` returns an empty list when a chain client is set and no initialized log decodes, instead of falling back to `getProject`. A connected wallet plus indexer lag empties the cause board.
- `fetchAllBoughtEvents` / `fetchAllSoldEvents` always start from block 0. Their siblings use the resumable helper. `fetchAllContentFundingEvents` claims rows come from four contracts and never filters by contract.

Also, `getIndirectlyAlignedProjects` returns subject ids, not project addresses, and `getUserContributionRankForCause` is typed as `| null` but never returns null (a missing user is rank 0, computed by asking for the top million).

### P2. Two page files that should be hooks and sections, not one function

- `CauseDetailPage.tsx` (~1,260 lines in one function): route load, badge, bookmark, plank publish, roster publish, and the board. `?focus=` scroll is reimplemented instead of the existing `boardFocusId` helper.
- `BridgeClusterPage.tsx` (~1,000 lines): the same parent-edit patch is copied through the JSX, and `draft!` is used in a couple of places.

Extract hooks and small components. Do not reorder load versus publish.

### P2. Commonality docs reimplement the shared docs page

`ui/src/commonality/pages/DocsPage.tsx` recopies lookup and link rewriting, and already dropped hash handling and the legacy redirects. Render the shared docs page and pass the example-tools block as a slot.

`WelcomePage.tsx` is an unused re-export. `StatementFundingPortalPage` and `CauseLeaderboardPage` are unused wrappers. `ExplorerPage` says it is kept for a third-party explorer, so do not delete it without a product check.

### P2. Platform-api claim class and duplicated implication evaluation

`platform-api-service/src/service.ts` inlines a registry ABI and repeats platform dispatch across resolve, challenge, confirm, and post lookup. Extract the Twitter/YouTube/Substack/DNS resolvers. Leave `signClaimProof` and transaction submit where they are until a signing change is the task.

Implication evaluation is implemented twice in `services/implication-attester/src/index.ts`, and the copies already disagree (HTTP error object versus a string; `alreadyAttested` is hardcoded false). One evaluation function, with status mapping kept at the route edge. The same gas-price fallback is copied in content-attester, implication-attester, and beat-agent.

### P2. Script copies of the address map and env parser already disagree

`VITE_` address lists are hand-maintained in `services.sh`, `deploy-commonality.sh`, `publish-ui-to-ipfs.mjs`, and `setup-env.sh`, and they omit different keys. Indexer alias order is also unshared (`ALIGNMENT_ATTESTATIONS_ADDRESS` versus the `_CONTRACT_ADDRESS` form). `parseEnv` is reimplemented beside `scripts/lib/parse-env-file.mjs`, and one copy strips a quote from only one side.

Smallest fix: one address-alias table and the shared parser. Do not reorder `setup-env.sh` writes or `services.sh` start order.

## Leave alone

These are long. They are not the mess.

- `AssuranceContracts.sol`. The reimbursement ratio must not be turned into a simpler loop.
- The rest of `DelegatableNotes.sol`, `DeployerGasTank` buy/refund validation, and the gas-tank decoders. Already split where it mattered.
- Hardhat test files. Long, but each case is small. Only the escrow test titles are wrong.
- `eventCacheClient.ts` archive/follow/split fallback. Fix the event-name list; do not restyle the fallback.
- `project-requests/fold.ts`, conceptspace statement-set queries, and displayable-document helpers.
- `indexer` route module, sync loop, and spend loop.
- `beat-agent`, `attester-core`, `finder-core`, and `bridge-creator`. Already split.
- `causeStore.ts` and `causeRoster.ts`. The pages that consume them are the mess.
- `setup-env.sh`, the ops pager, and the verifier operator. Procedural on purpose.

## Suggested order

1. The two indexer/SDK lies that hide data: wrong creation-event name, capped “get all” reads, and reimbursement errors shown as zero.
2. Beat-memory load/save, before any split of that file.
3. Indexer env knobs, so the next Render edit changes the process that is actually running.
4. Escrow and veto comments, so the next reader does not “fix” the live clock.
5. `useCauseFromRoute` and the shared offer/contribution state.
6. Everything marked P2, only when that file is already open.
