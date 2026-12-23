# Handoff: update the mediator docs, not the runtime

The published object is already a sealed bridge and a bridge set. Spec: `specs/product/bridge-sets.md`. Settled URLs: set at `/bridges/:owner/:slug`, one bridge at `/bridge/one/:owner/:slug`. Editors: `/bridges/new`, `/bridge/triple`.

The previous session renamed the leftover cluster *code* names and the docs that were on that list. That work is **uncommitted** on the current branch. Do not redo it. See `continuity/2026-12-23-bridge-sets-rename-and-docs-handoff.md` for what was in scope there.

## Does the mediator need an update?

Yes, the **founder-facing description**. No, the **tick runtime**.

A tick that names parent causes already publishes sealed bridges and one set (`services/bridge-creator/src/setFromTick.ts`, `setPublisher.ts`). The artifact reads `set_slug` and still accepts `cluster_slug`. Do not write a new artifact field named cluster. Do not regenerate frozen campaign JSON. Do not wipe local data.

What still tells a founder or a fresh agent to build the old object:

- `docs/founder/mediator-for-your-cause.md` — paragraph 3 still describes **Copy brief** and a bridge cluster. The last sentence of “Publish the reusable UI blocks” still says a published bridge cluster opts in by address, and links `specs/product/bridge-causes.md`. Opt-in is still by address (`ClusterMediatorOptIn` on the set page and `MediatorPage`). The object is the set, not a cluster. The brief and `/bridge/new` editor are gone.
- `specs/product/bridge-creator.md` opening still says parent causes are published as ordinary natural / modified / bridge causes, and points at `bridge-causes.md` as the current presentation. That is the old object. Point at `specs/product/bridge-sets.md`. This file should stay the statement-level engine and the LLM runtime.

Anchor `cluster_id` is a different thing: a group of side-a / side-b / common-ground anchors for featuring (`services/bridge-creator/README.md`, example JSON under `services/bridge-creator/config/`). Do not rename that unless you first confirm it is the same confusion. It is not the published cluster document.

## Do

Update those two docs so a fresh agent cannot follow them into a cluster, a modified roster, or a bridge board. Keep the scaffold command, the blank strategy prompt, and “opt in to the address, not the page.” Wording-help verbs stay (`draft-modified-plank`, `draft-stand-in-sliver`, `draft-bridge-plank`, `critique-triple`); they do not publish.

If `services/bridge-creator/README.md` has an operator step that publishes a cluster document, fix that step only. Do not rewrite the strategy prompt inside `config/csm.example.json`.

## Do not

- Restore `/bridge/:draftId`, modified rosters, or `causestarter.bridge-cluster` / `commonality.bridge-cluster`.
- Rename `ClusterMediatorOptIn` or anchor `cluster_id` in this pass.
- Touch `specs/decisions/**` or `workflow/reviews/**`.
- Commit unless asked. The rename from the previous session is still uncommitted; do not split it away by accident.

## Suggested skills

- `use-subagents-if-helpful` — only if the README sweep is larger than the two files above.
- `verifier-brief` before claiming the docs are safe to follow. Do not run a full verifier campaign unless a check fails.
