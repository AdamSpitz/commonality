# Handoff: home page should resume folds and paint last card lines

Next session implements the agreed fix. Do not redesign home. Do not build published fold snapshots.

## Decision (already made)

Two layers, both using existing mechanisms:

1. **Event history resumes** via `runResumableFold` (`sdk/src/utils/resumableFold.ts`) and the UI IndexedDB store (`ui/src/shared/stores/foldCache.ts`, attached in `ui/src/shared/hooks/useMachinery.ts`). Do not add a second accumulator store.
2. **Live chain levels are a view snapshot**, same idea as cause-board snapshots in `foldCache.ts` (`boardSnapshotCacheOptions`, `loadAlignedListSnapshot`). A cursor cannot skip `totalReceived` / threshold / outstanding reimbursement.

Rejected: the "published fold snapshot" idea in `specs/tech/indexer/fold-performance-plan.md` ("Ideas for later"). Explicitly not approved. A first visit still downloads history once.

## Why reload is slow

The runner exists and is not broken. Local indexer at the time of the diagnosis: chain 31337, head/finalizedThrough block 385, segment size 50_000 so the archive is empty, but `finalizedThrough` is still 385 so a resumable fold **can** persist. Home mostly never asks it to.

Home (`ui/src/commonality/pages/HomePage.tsx`, cards in `ui/src/commonality/components/FollowCard.tsx`) waits on:

| Read | Where | On the runner? |
|---|---|---|
| Per-plank alignment + per-project `AssuranceContractInitialized` + chain snapshots | `useCauseProjects` → `getAllAlignedProjectsForCause` / `foldAlignedProjectFunding` in `sdk/src/subsystems/fundingportals/queries.ts` | No |
| Creation time for the "new since" headline | `useProjectCreationTimes` → `loadProjectWithCache` / `getProject` **again** per address | Project fold is resumable, but this is a second pass after the snapshot read |
| Every `RefUpdated` | `fetchAllRefUpdatedEvents` in `sdk/src/utils/eventCacheClient.ts` (bookmarks, `loadProjectRequestBoard`) | No. Sibling `fetchEventNamesResumable` already exists for delegation / note-intent / purchase-lifecycle |
| Every `DataPublished` / `DataRetracted`, then IPFS resolve of each doc | `loadVolunteerDiscovery` in `sdk/src/subsystems/volunteer-discovery/queries.ts` | No. Event cursor alone is not enough; resolved records must be kept by data id |
| Standing pledges, content funding | `useCauseMonthlyPledges`, `useContentFundingState` inside `useCauseProjects` | Yes |

Collapsed card rows do not mount `CauseBoard` (`Collapse unmountOnExit`). The wait is the summary hooks, which set loading and show `PendingValue` until the live pass finishes. There is no home equivalent of paint-last-result.

Spec for what the cards must show: `specs/product/home-page.md`. Do not change delta/`lastSeenAt` rules. Loading home must not advance `lastSeenAt`.

Indexer model and what is already on the runner: `specs/tech/indexer/README.md` (Fold Versioning) and `specs/tech/indexer/fold-performance-plan.md` steps 3–5 (done). `getRefsByName` / work-request board were left global on purpose for those steps and never moved onto the runner. That move is in scope now because home pays for it every reload.

## Implement

1. **Resume the global event downloads home refetches.** `RefUpdated` through the same pattern as `fetchEventNamesResumable`. Volunteer publication pointers the same way, and persist resolved discovery records keyed by data id (fold store or the existing IndexedDB cache — one mechanism, versioned, dropped on version mismatch). Callers that already topic-filter must stay filtered; do not widen them into a global fetch just to share a cache.
2. **Stop the second project pass.** Carry `createdAt` (or block timestamp) out of the alignment/snapshot read so `useProjectCreationTimes` does not fold each project again for the headline.
3. **Paint last collapsed lines, then revalidate.** Snapshot the follow-card summary (open count, funding left, unreimbursed count and amount, new-project count, pledge/skill/request counts) keyed by follow id, statement set, and trust keys. Show it immediately on reload; refresh behind it; do not treat the snapshot as fresher than the live result once that returns. Follow the cause-board snapshot versioning in `foldCache.ts`. Do not snapshot expanded `CauseBoard` previews; those already have their own snapshot when mounted.
4. **Docs.** Update the fold-versioning section in `specs/tech/indexer/README.md` only for what you actually put on the runner. Do not edit the fold-performance plan's "Ideas for later" into an approved step.

## Out of scope

- Published snapshots, CDN fold artifacts, indexer derived tables.
- Changing home layout, row nouns, or follow/`lastSeenAt` semantics (`specs/product/home-page.md`).
- Syncing `lastSeenAt` or collapse state across devices.
- Testnet/mainnet deploys. Local data may be wiped (`./scripts/data.sh --wipe`) unless the user says otherwise.
- New branch per task. Stay on the current branch. Compare to `dev`. See `workflow/branching.md`.

## Check

- Repeat load of `http://localhost:5174/` as Hardhat #0 should paint last card lines without waiting on a full history download. Tail + chain reads may still run.
- A from-scratch fold and a resumed fold must match (extend `sdk/src/utils/resumableFold.test.ts` or the touched query tests, including a boundary block).
- Version mismatch drops the stored record.
- Home tests around `FollowCard` / `useCauseProjects` if the loading/snapshot behavior changes.

## Suggested skills

- `using-verifier` only if you add or edit a check. Do not use it just to run tests.
- `run-verifier` if the user asks to run an existing check.
- `browser-driving` to confirm the logged-in home reload paints instead of sitting on "Loading projects" / "Checking what changed".
- `document-is-too-long` if a spec edit starts restating the fold plan.
