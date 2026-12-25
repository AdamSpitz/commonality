# Fake data and seed data — living plan

Tell a fresh LLM: **read this file, then do the next unchecked item under [Next](#next).** Do not invent a second seed pipeline. Details of *how* to write statements live in [`statement-generation.md`](./statement-generation.md). Tiny Commonality story: [`christian-secular-tiny-seed.md`](./christian-secular-tiny-seed.md). Commands: [`README.md`](./README.md).

This file is the **index** of current state and remaining work. Update it when work lands.

## Four different jobs (do not mix)

| Job | What it is | What it is not | How you get it |
|---|---|---|---|
| **A. Tiny local world** | A *small* set of **fake** users, projects, signs, alignments, content rounds, and a few statements with the **right shape**, so UI/tests have something to look at | Not a catalog for real users. Not a load test | `./scripts/data.sh --seed` (default **tiny** / `npm run gen:tiny`). Verifier `stack.fresh-seeded` |
| **B. Demo / Alignment fixtures** | Same idea as A, plus formal seed-content statements and **replayed** explorer/nudge/finder outputs | Not live workers. Not mass generation | `./scripts/data.sh --seed=demo` (`gen:seed:local`) |
| **C. Real seed statements** | Curated **Conceptspace** texts for early users: signable planks, later bridges. Statements can be real; **do not** invent fake users or projects for this job | Not random `universe.json`. Not stress traffic | Author into `statement-generation-exercises/`, human-accept into `seed-content/*.json`. Process: [`statement-generation.md`](./statement-generation.md) |
| **D. Mass fake user activity** | Random users + random actions (beliefs, buys, delegations) to **stress** contracts/indexer | Not realistic UI narrative. Not the statement catalog | `./scripts/data.sh --seed=small\|medium` or `npm run gen:large` (100 users / 10 rounds). **1000+ users is not built** |

Job C is statements only. Jobs A/B/D create on-chain activity. Tiny (A) **does not** publish the random 12-statement universe slice.

## Current state (2026-08-31)

### A — Tiny world

**Usable for Commonality UI.** Hand-authored personas (~10 projects), Christianity + secular-conservatism boards (naturals only), mediator #8 cluster, local-food garden, content-funding rounds, Hardhat #0–#9 bookmarks.

- Live attester: 6 designed-yes / 6 designed-no on the Christian×secular triples.
- **Weak implication demo:** camps already share the civic conclusion; commonality is just the policy. Keep as “two nearby camps.” Do **not** polish that pairing into a fake middle-ground. Do **not** train generation on it.
- Nudges exist on #8; subscriber dashboards of #0 do not show them (suggester strip follows #0).
- Optional leftover: align `bridge-creator` example anchors with these texts.
- **Second cluster (2026-08-31):** accepted abortion compromise is also published by tiny (`data/tiny-clusters/compromise-abortion.json`). Left parent `#3` `abortion-left`, right parent `#6` `abortion-right`, mediator `#8`. Christianity/secular boards unchanged.
- **Generic cluster driver (2026-08-31):** tiny bridge clusters are JSON in `data/tiny-clusters/` plus `seedTinyCluster.ts`. Do not add `compromiseAbortion.ts`-style modules for new topics.
- **Work skills (2026-11-30):** `seedWorkSkills.ts` publishes skill pledges and skill requests from Hardhat personas onto statements they already sign (including Hardhat #0). Wired into `publishSeedChristianityCause`. Campaign plans and `generateUsers` also assign catalog skills (`skillCatalog.ts`): each user has skills, each project has `requiredSkills`, and a plan appends `pledge-work-skill` / `request-work-skill` writes. Old mined campaign directories are unchanged until someone re-plans them.
- **Project requests:** `seedProjectRequests.ts` publishes a few project requests onto statements those personas already sign, wired into `publishSeedChristianityCause`. Campaign plans also append one `publish-project-request` per cause (a believer, before any provider). Old mined campaign directories stay unchanged until re-planned.

### B — Demo

Implemented. `data/seed-worker-outputs.json` replayed on `seed=demo`. **Never fully walked in the UI** after the Riverside garden storyline. Local public-goods use cases A5/E2 still thin. Parked in root `someday-maybe.md`.

### C — Real statements

Curriculum in [`statement-generation.md`](./statement-generation.md):

| Step | Status |
|---|---|
| 1. Simple public-goods causes | Gold + live `seed-content/simple-causes.json`. List not complete. Nested-place rollup is **board inclusion**, not implication |
| 2. In-camp variants | `npm run gen:proliferation` exists (attester/finder test, not a user catalog) |
| 3. Real-gap bridges | **Four** accepted triples: abortion (`seed-content/compromise-abortion.json`, 2026-08-30), immigration (`seed-content/compromise-immigration.json`, 2026-08-31), crime (`seed-content/crime-repeat-offenders.json`, 2026-08-31), and LGBT schools (`seed-content/lgbt-schools.json`, 2026-08-31). Abortion also has a tiny-seed cluster. |
| 4. Non-political public-goods bridges | Not started |
| Gate cause-assist on the same checks | Exercise 3 **done 2026-08-31** |
| Bulk hundreds of unique planks | Wait until step 1’s loop is trusted without wordsmithing. Do **not** mass-generate triples until more than one real-gap cluster survives attester + routing + read-aloud |

Checked-in `data/seed-implication-evaluations.original-variants.json` is **stale** vs the nested-place prompt (root TODO).

### D — Stress activity

`gen:small` / `medium` / `large` work. README still lists 1000+ users, visualization, and deep indexer validation as future.

### E — Inspectable testnet demo batches

Implemented 2026-09-14. `./scripts/generate-testnet-data.sh --yes` creates a deliberately
bounded five-user Base Sepolia batch; this is not the mass-activity job. Every local or
testnet simulation now appends an AES-GCM-encrypted run document and reverse-chronological
registry under `output/test-data/`. Commonality's `/admin/test-data` route decrypts a
capability URL locally, shows the objective run contents, and can connect in memory as any
disposable fake user. `scripts/publish-test-data.sh` pins only encrypted files and advances
a dedicated test-data IPNS name; mainnet is hard-disabled.

The local capability file (`output/test-data/.admin-capability`) is fair game for a
coding agent: read it and open the admin URL when inspecting this UI. Details:
[`README.md`](./README.md#browsing-generated-runs).

## Next

Do these in order unless Adam names a different one. Each item is a session-sized chunk.

1. **[x] Feature a real-gap cluster in tiny (or add a second cluster).** Added the accepted **abortion compromise** cluster beside Christianity/secular boards (option a). Generic driver: `seedTinyCluster.ts` + `data/tiny-clusters/*.json`.
2. **[x] More left/right bridges — remaining Adam topics done for abortion, immigration, crime, LGBT schools.** One topic per exercise file. Reuse hidden-majority-patterns (`common-sense-politics` `docs/end-user/common-sense-majority/hidden-majority-patterns.md`); do not fork a second wording of a pattern that already has a canonical example. **LGBT schools accepted 2026-08-31** (`seed-content/lgbt-schools.json`, fact-conditional — not the Christian×secular unbundle). Optional later: LGB-vs-T coalition unbundling as a separate file.
3. **[x] Gate cause-assist** (`/atomize`, `/sharpen-plank`, `/critique-triple`) so failed checks are not shown. Same pipeline as seed. Statement-generation exercise 3. Quality gate in `cause-assist/src/statementQualityGate.ts`.
4. **[ ] Demo-seed live UI pass** (`--seed=demo`) and thicken local public-goods if A5/E2 still invisible. Root TODO already has this.
5. **[ ] Refresh implication-evaluation corpus** after a model that returns JSON. Root TODO.
6. **[ ] Volume of simple-cause uniques** (hundreds) only after (1)–(2) prove the loop. Then conceptspace seed, **no** fake users/projects.
7. **[ ] Stress scale** (`gen:large` today is 100 users). 1000+ users, graphs, indexer deep-compare: not started.
8. **[ ] Incentive demonstrations** — three synthetic stories (Civility's changed choice, a negative replication, a shared migration where money is not a commitment). Inventory, scenarios, and the authoring template: [`incentive-demonstrations.md`](./incentive-demonstrations.md). Do not put that backlog back into the public strategy page.

### F — Network societies pilot

2026-10-22: the current batch was rechecked against the live local stack: 446/446
actions reconcile at chain/indexer head 606. Its existing test-data run
`20261021T203254843Z` now includes 13 area pages under the run's **Demo by area**
section, with relevant statements, bridges, projects, and fake users with mined
activity. Each page supports switching to those users. No campaign rerun was needed.

The four-family pilot (crypto merchants, Grey County civic life, Christian teaching, home learning) is in [`campaigns/network-societies-v1-pilot.md`](./campaigns/network-societies-v1-pilot.md). A local run on 2026-10-16 mined and reconciled 207/207. That output predates the persona belief pins. Do not regenerate into `output/campaigns/network-societies-v1-pilot/`. Cause pages list the shared class-host directory once the alignment-trust bootstrap wallet has gas. Six brainstorm families (low-carb, cancel-proof support, unwoke, Democracy 2.0, Islamic reform, less regulation) stay unauthored on purpose. The campaign plan is [`brainstorming/network-societies-campaign-plan.md`](./brainstorming/network-societies-campaign-plan.md).

Batch 2 keeps those four families and adds the accepted abortion bridge, the accepted schools-pushing bridge, an Owen Sound voting trial, the remaining draft bridges, a Canada–US family past the five-statement draft, and a plain AI-pause board. The note is [`campaigns/network-societies-v1-b2.md`](./campaigns/network-societies-v1-b2.md). The source manifest, after the 2026-10-21 voting bridge and the employment appeal cut, is 72 users, 74 statements, and 55 projects. The minors' medicine draft was deleted the same day. Eleven modified-to-commonality arrows are allowed. The employment pair is not among them. The mined directories still have the older sentence set. A local run on 2026-10-16 mined and reconciled 446/446 into `output/campaigns/network-societies-v1-b2/`. That directory is the earlier plan. Do not regenerate into it or into `output/campaigns/network-societies-v1-b2-ai-pause/`. The later plan, in `output/campaigns/network-societies-v1-b2-canada-us/`, mined and reconciled 523/523 on 2026-10-19. Do not regenerate that directory either. Reviewed boards are good enough for now. Canada–US has four shop-here projects. Journey 2 was walked in the browser on 2026-10-19; the note is at the end of the campaign plan. Journey 5 was walked in the browser on 2026-10-19; Pat's note is back with Pat after the planned revoke, and Ned does not hold it. A copy of that manifest, [`campaigns/network-societies-v1-b2-reimburse.json`](./campaigns/network-societies-v1-b2-reimburse.json), adds the reimbursement field. Its plan mined and reconciled 527/527 on 2026-10-19 into `output/campaigns/network-societies-v1-b2-reimburse/`. Do not regenerate that directory. That project page was walked on 2026-10-19. A further copy, [`campaigns/network-societies-v1-b2-note-spend.json`](./campaigns/network-societies-v1-b2-note-spend.json), plans one delegated payment-token spend (June to Willa, one 0.01 receipt). That plan mined and reconciled 524/524 on 2026-10-20 into `output/campaigns/network-societies-v1-b2-note-spend/`. Do not regenerate that directory. That note and project were walked on 2026-10-20. The class-host directory is one contract on the civic, Christian teaching, and home-learning boards; that walk is in the campaign plan. Journey 7 (a recorded alignment decline) was dropped on 2026-10-20. Do not add negative alignment attestations for it. The current manifest was planned and mined on 2026-10-21 into `output/campaigns/network-societies-v1-b2-current/` (446/446, head 606). That run includes Printed moderator checklist and Plain-text Grey County notice. Both were walked on the boards that share their sentences on 2026-10-21. Do not regenerate that directory. The older mined directories still have the earlier sentence set.

## Pointers

- Kinds of data also summarized in [`README.md`](./README.md), [seed-content rationale](/specs/tech/subsystems/conceptspace/seed-content/README.md), [local development](/workflow/local-development.md).
- Demo UI pass and implication-regression refresh are parked in root [`someday-maybe.md`](/someday-maybe.md), not the active inbox.
- Do not file a second Christianity, a second abortion wording, or random `universe.json` statements into tiny.
