# Handoff: finish removing bridge clusters

Next session should close the leftover old-model pieces. Do not reintroduce bridge clusters, modified cause boards, or a bridge board as the published object. The product spec is `specs/product/bridge-sets.md`. Settled names: bridge set at `/bridges/:owner/:slug`, one bridge at `/bridge/one/:owner/:slug`. A bridge may appear in a set only once. Pages read the sealed documents; the chain is only for signer counts, funding, and attester confirmation.

## Done

- Sealed bridge and bridge set documents, publish/read, grid page, set authoring at `/bridges/new`, and sealing from `/bridge/triple`.
- Old cluster editor, cluster document type, and roster `bridgeCluster` link are deleted. `/bridge/new` redirects to `/bridges/new`. `/bridge/:owner/:slug` redirects to the set URL.
- Bridge-creator tick and campaign `create-bridge` publish a sealed set, not a cluster document. See `services/bridge-creator/src/clusterFromTick.ts` and `fake-data-generation/campaignActionAdapter.ts`.
- Tiny-seed publisher writes parent boards plus sealed bridges and a set (`fake-data-generation/seedTinyCluster.ts`, `sealedBridgesForCluster`).
- SDK, fake-data-generation, and bridge-creator typechecked. SDK mocha was green. UI tests were not rerun after the last deletions.

## Loose ends

1. **Campaign planner still builds the old boards.** `fake-data-generation/campaignPlanner.ts` still emits `create-bridge-board` actions for modified-left, modified-right, and a commonality cause board so JSON target counts stay valid (`fake-data-generation/campaigns/medium-realistic-v1.json`, `medium-realistic-v2.json`, and the network-societies manifests). Those boards are no longer tagged as cluster members. Finish this by publishing only natural parent boards plus a sealed bridge/set, then update the planner test (`fake-data-generation/test/campaignPlanner.test.ts`, “five boards and a cluster”) and the manifest `targetCount`s. Do not regenerate frozen campaign JSON unless a check requires it; prefer adjusting the rules the planner is validated against.
2. **Rename the leftover “cluster” wording in code that no longer means the old object.** `planClusterFromTick`, `publishTickCluster`, `clusterSlug` on the bridge-creator config, and `cause-assist/src/bridgeClusterAssist.ts` are names only. Wording help can stay; it must not publish a cluster. Rename only if it is cheap and tests move with it.
3. **Docs that still tell an agent to build a cluster.** Glossary and `specs/product/bridge-causes.md` already say superseded. `docs/founder/bridge-cluster-wording-help.md`, `specs/product/bridge-cluster-as-nudger.md`, and `docs/end-user/commonality/for-llms.md` may still describe the old path. Point them at bridge sets. Do not rewrite historical ADRs.
4. **UI check.** Run the Commonality page tests that touch bridges (`BridgeTriplePage`, `CauseBridgesSection`, `MediatorPage`) and fix whatever the deletions broke. `ui/src/commonality/lib/bridgeNudges.ts` no longer inverts cluster pairs; parent→modified nudges are published from the triple page via `publishNudgeBatch`.

## Do not

- Restore `/bridge/:draftId`, modified rosters, or `causestarter.bridge-cluster`.
- Add a headline signer or funding total for a whole set.
- Wipe local data unless a seed republish is required. Local data is disposable if it is.

## Suggested skills

- `use-subagents-if-helpful` if the campaign-manifest count change and the doc sweep are done in parallel.
- `verifier-brief` before claiming the leftover work is done; do not run a full verifier campaign unless a check fails.
