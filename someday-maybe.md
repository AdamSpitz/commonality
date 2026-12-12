# Someday / maybe

Not a to-do list. Parked so [TODO.md](./TODO.md) and [inbox.md](./inbox.md) stay short. Nothing here is scheduled. If we pick up that area again, reinvent the task from the linked spec rather than treating this file as a backlog.

## Product and copy

- Landing-copy nits: CSM front-loads the mediator toggle and says “the other side’s bullshit”; Aligning repeats its tradeoff; Tally’s “Sign once, counted forever” states a future goal as current. Civility’s hero was reviewed and is fine.
- Talk to real groups and model their actual world, not a vague demo. Milestone 3 in [workflow/milestones.md](workflow/milestones.md).
- How much founder plumbing we absorb, if any — do not default to “we host it.” [what-a-founder-needs.md § 3.3](docs/founder/what-a-founder-needs.md#33-open-question-how-much-of-this-should-we-absorb). Related: a middle ground where we run a vertical’s mediator until they host it.
- Make alternate UIs or AI services easy (Sam wants to try). Not a need of ours.
- Trust-graph burden vs. verifiable project credentials. [alignment-anti-abuse.md](specs/product/alignment-anti-abuse.md).
- Is use-case A2/A3/A5/A6 one combinator project? Inventory: [use-cases.md](specs/product/use-cases.md). Demo seed is still politically flavoured, so A1/A5/E2 are hard to show.
- Follow projects aligned with *similar* statements, then optionally attest so they appear on your own board.
- Statement-drafts in browser `localStorage` (`ui/src/commonality/lib/causeStore.ts`) do not survive devices or a cleared origin. Durable options exist; don’t re-centralize to fix it.
- Bridge-creator rehearsal (CSM beat-agent, Civility context adapter, signing outcomes into anchor reflection). Steps: [bridge-creator-csm-next-steps.md](workflow/bridge-creator-csm-next-steps.md).
- Short-distance bridge policy (faithful write-up, not only concessions). [bridge-creator.md](specs/product/bridge-creator.md).
- Beat-memory should notice influential channels without storing a political profile. Separate from the X restricted-use fix, which stays on the active list if beat agents ship.
- Implication hints: storage, who may send them, and how a hint cannot cheaply force attester work. [statement-proliferation.md](specs/product/statement-proliferation.md) §7.
- Generalize content funding into structured work types. Design: [structured-fundable-work.md](specs/product/structured-fundable-work.md). UI still mostly creates records; version/history and a browser playground are undone.
- Work-item funding history in the UI (`WorkItemRegistered` / `WorkItemReleased`), and a live local browser check of reservation conflicts.
- `StatementPicker` only searches the top 100 statements by popularity (`StatementPicker.tsx`). Suggestion quality will rot before speed does.
- Believer-set fold at 10⁵ signers is correct but heavy (~100 MB, seconds). Do not build an indexer aggregate or single-block pagination until that wait is actually a problem. [shaping-your-cause-statements.md § Scale](docs/founder/shaping-your-cause-statements.md#scale-the-fold-is-fine-the-transport-is-slow).
- Notify a donor when a delegate schedules a spend. Rules: [waiting-period.md](specs/tech/subsystems/delegation/waiting-period.md). No opt-in store or sender yet.
- Geographic board rules on home follow-card summaries (`FollowCard.tsx`, `useCauseProjects.ts`) so counts match the expanded board.
- Volunteer discovery still scans every publication (`loadVolunteerDiscovery`). Bound it before the set grows.
- Statement images: contract not on the live testnet set. Deploy on the next contract publish, not as a new focus. [statement-images.md](specs/product/statement-images.md).
- Mosaic-safety worker needs its own vision-capable model before live image judgments. It shares `CAUSE_ASSIST_COHERENCE_MODEL` and fails closed.
- Civility-bot: fresh source checks, a non-stubbed onchain rehearsal, and reconcile the $0.005/post read estimate with the invoice. Policy: `../common-sense-politics/specs/civility-bot.md`.
- Per-token escrow labels on legacy content-funding screens (dashboard, project section, claim modal). Do not label another token as the first project’s currency or ETH.
- Think through the further delegation-narrowing ideas in [delegation-narrowing.md](specs/product/legal/delegation-narrowing.md). Baseline is already filed. Still open: vouch-based risk tiers, signed spend rules, refunds back to the donor, expiring authority, a cancel-only watcher, and whether the delegate should ever hold a balance. Not legal advice, and not a decision yet.

## Scale, storage, chain

- EthStorage (or another durable store) behind `ContentResolver`; whether Base is still the right chain. Spikes and notes: [spikes/ethstorage](spikes/ethstorage/README.md), [l1-vs-l2.md](specs/tech/l1-vs-l2.md), [cross-chain-notes.md](specs/tech/cross-chain-notes.md), [multi-chain.md](specs/tech/multi-chain.md). Archive-RPC risk on the current path stays in the inbox.
- Financial-screening simplification session. Deferred; v1 guarantees no policy list can move money. [financial-screening.md](specs/tech/subsystems/policy-lists/financial-screening.md).

## Testnet redeploys and old simulations

- When rolling testnet contracts, also publish `NoteIntent` (cold-start narrowing) and `ContentRegistry` / `ProjectFactory` / `CreatorAssuranceContractFactory` (work-item registrar). Update addresses and start blocks. Do not touch mainnet. Local wipe does not update Base Sepolia.
- Paused v2 step-14 remote run (392/1508). Resume notes: `continuity/2026-10-02-v2-funding-step14-handoff.md`. Working plan says not to mix mass activity into the shared lab.

## Seed and demo data

Living index: [fake-data-generation/PLAN.md](fake-data-generation/PLAN.md).

- Walk `./scripts/data.sh --seed=demo` in the UI (Riverside garden vouch, contributions, success attestation). `stack.fresh-seeded` only seeds `tiny`.
- More local public-goods coverage so use-case rows A5 and E2 are visible. Stock images (“Community garden”, “Clean water”, “Learning circle”) are unused.
- Refresh `data/seed-implication-evaluations.original-variants.json` against the current implication-attester fingerprint (nested-place rollup). Do not restamp without live decisions. A v4-flash pass stalled on empty completions.
- Alignment-trust bootstrap integration test: unknown-wallet vouch → `TrustSet(..., 100)` → one-hop fallback → denylist removes it. Personal trust replaces the fallback rather than merging.

## Indexer and reader follow-ups

- Statement-set reader: HTTP follower-route tests, and the multi-key persist is not a transactional snapshot. Document reads use current publication state, not the frozen block.
- Fold-archive: segment manifests rebuild every window; gateway cache key ignores `Accept-Encoding`; implications fold key ignores an implications-contract change.

## Sibling repo and harness

- `common-sense-politics`: own install/CI/deploy (no remote, symlinks today), and port the Civility/CSM e2e and verifier leaves that left with the extraction.
- Verifier package still points at `../verifier`. Publish and switch back only once the registry build has skipped results, expense metadata, tree views, and `verifier-web`.
