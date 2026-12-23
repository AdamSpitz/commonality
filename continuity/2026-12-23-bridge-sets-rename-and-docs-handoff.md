# Handoff: finish the bridge-set rename and the old checklists

Next session should finish the naming and the agent-facing docs. The object model is already switched. Do not reintroduce bridge clusters, modified cause boards, or a bridge board as the published object. Spec: `specs/product/bridge-sets.md`. Settled URLs: set at `/bridges/:owner/:slug`, one bridge at `/bridge/one/:owner/:slug`.

## Already committed

- `64504732` — cluster editor, cluster document, and cluster routes removed. Sealed bridge and bridge set are what get published.
- `75df723c` — campaign planner publishes two natural parent boards and one sealed set. Manifest `create-bridge-board` targets are 0. Frozen campaign JSON was not regenerated.

There is no product reason to keep the old function names. They describe an object that no longer exists, so a fresh agent will rebuild it. Rename them. The only compatibility shim worth keeping is the mediator artifact JSON key `cluster_slug` (`services/bridge-creator/src/mediatorConfig.ts`): operators may already have that field. Read `set_slug` if present, and keep accepting `cluster_slug`. Do not write a new artifact field named cluster.

## Rename

Code and tests only. Move tests with the names. Do not rename historical ADRs.

- `services/bridge-creator/src/clusterFromTick.ts`: `planClusterFromTick` plans a bridge set. File can become `setFromTick.ts`. `clusterSlug` argument is the set slug (`setSlug` already exists on the plan).
- `services/bridge-creator/src/clusterPublisher.ts`: `publishTickClusterDocuments` publishes the sealed set. Callers: `src/index.ts`, `src/runner.ts`, `test/runner.test.ts`, `test/clusterFromTick.test.ts`.
- `services/bridge-creator/src/config.ts`: `clusterSlug` is the set slug, filled from `cluster_slug` today.
- `cause-assist/src/bridgeClusterAssist.ts` and its test: wording help only. Rename the module. It must not publish a cluster. Verbs stay (`draft-modified-plank`, `draft-stand-in-sliver`, `draft-bridge-plank`, `critique-triple`).
- Seed leftovers that are names, not the old object: `publishChristianSecularBridgeCluster` in `fake-data-generation/seedChristianityCause.ts`, `clusterSlug` on tiny-cluster JSON (`fake-data-generation/data/tiny-clusters/*.json`, `seedTinyCluster.ts`). Renaming the JSON field means updating every fixture and the loader together. Do that. Do not change the published slug strings (`christian-secular`, `compromise-abortion`).

`ClusterMediatorOptIn` is the address opt-in on the set page. Rename only if the call sites move in the same edit. Behavior stays: subscribe to the mediator address, not the page.

## Docs still telling an agent to build a cluster

Banners were added to `docs/founder/bridge-cluster-wording-help.md`, `specs/product/bridge-cluster-as-nudger.md`, and `docs/end-user/commonality/for-llms.md`. The bodies still describe `/bridge/new`, `BridgeClusterPage.tsx`, and publishing a cluster. Update those bodies so a fresh agent cannot follow them. Point at `/bridges/new`, `/bridge/triple`, and `specs/product/bridge-sets.md`.

Also update, do not leave as instructions:

- `docs/founder/bridge-cluster-wording-help.md` (the table and the `/bridge/new` brief steps)
- `docs/founder/the-other-cause.md` (`/bridge/new` parent slots)
- `specs/product/bridge-cluster-as-nudger.md` checklist items that name `BridgeClusterPage.tsx` and `commonality.bridge-cluster`
- `commonality-ui/README.md` (`/bridge/new`)
- `workflow/local-development.md` (bridge-cluster editor)
- `fake-data-generation/christian-secular-tiny-seed.md` (`BridgeClusterPage` refetch note — that page is gone)
- `cause-assist/README.md` if it still says the verbs author a cluster

Leave alone:

- `specs/decisions/**` (historical ADRs)
- `workflow/reviews/ugly-code-review-2026-12-13.md` (a past review)
- `specs/product/bridge-sets.md` “Why” section, which describes the old object in order to replace it

End-user docs must not link to unpublished spec paths. Use inline code for `specs/product/bridge-sets.md` in `docs/end-user/**`. The inventory check failed on that once.

## Already checked

`BridgeTriplePage`, `CauseBridgesSection`, and `MediatorPage` passed in the `75df723c` pre-commit hook, along with the rest of `npm run test:fast:raw`. Do not rerun that whole hook unless the rename touches those pages. After the rename, typecheck `services/bridge-creator`, `cause-assist`, and `fake-data-generation`, and run their package tests.

## Do not

- Restore `/bridge/:draftId`, modified rosters, or `causestarter.bridge-cluster`.
- Add a headline signer or funding total for a whole set.
- Regenerate frozen campaign JSON.
- Wipe local data unless a seed republish is required.

## Suggested skills

- `use-subagents-if-helpful` — one child for the bridge-creator rename, one for the doc sweep.
- `verifier-brief` before claiming this is done. Do not run a full verifier campaign unless a check fails.
