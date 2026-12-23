# Bridges and bridge sets

Status: proposed (2026-12-22). Replaces the object model in [bridge-causes.md](./bridge-causes.md) ("The shape"). The product rules in that file (modified wording sounds like the side, authorship is loud, nudge path is parent → modified, staleness is public) still apply.

## Why

A published bridge cluster today holds:

- the camps' own cause boards, by owner + slug (can change)
- one modified cause board per camp, by owner + slug (can change)
- one bridge cause board, by owner + slug (can change)
- a list of statement → statement pairs, pinned to exact statements, each with a role

Two problems:

1. **The halves can disagree.** The boards are "latest version" pointers and the pairs are pinned. When anyone republishes a board, the pairs can point at statements the board no longer contains.
2. **The structure people want is not stored.** A cluster with planks on several topics is really a grid (topics × camps). The grid is only implied by the pair list, so the published page shows one "common ground" box and loses the topics (`BridgeClusterPublished.tsx`).

There is also no way to build the grid out of bridges that already exist, including someone else's.

## The rule

**A composite object refers to its parts by exact version (content ID), never by "latest."** Only a top-level handle (owner + slug) moves to the newest version. To change a part, publish a new version of the composite that points at the new part. Git works the same way: commits point at fixed snapshots, and only branch names move.

## Layers

1. **Statement.** Unchanged. Fixed text, identified by its content ID.
2. **Implication link.** Unchanged. The implication attester's confirmation that statement A implies statement B. It belongs to no page. Bridges *record* which links they need; the attester decides whether they hold.
3. **Bridge** (one topic). A sealed object:
   - `topic`: a short label ("abortion cutoff")
   - `camps`: a list of `{ label, natural?: statementCid, modified: statementCid, naturalSource?: { owner, slug, rosterCid } }`
   - `commonGround`: statementCid
   - `author`: address

   Links it needs: each `modified → commonGround`; each `natural → modified` is the nudge path, and `modified → natural` where true. `naturalSource` pins the exact board version a natural statement was taken from, when there was one.

   A bridge may also have an owner + slug handle, so its author can publish a corrected version. Anything that includes the bridge pins one version.

   Today's `/bridge/triple` publishes almost exactly this, but does not seal it as one object.
4. **Bridge set** (the grid). A sealed object:
   - `title`, `note`, `author` (the mediator address)
   - `camps`: labels defined once for the whole set ("left", "right", "libertarian")
   - `bridges`: a list of `{ bridgeCid, campMap }`, where `campMap` maps each of the bridge's camps to a set camp (or to "not in this set")

   Columns are bridges; rows are set camps. A bridge that has no entry for a set camp leaves an empty cell. That is normal: modified wording is usually narrower than a camp's whole platform.

   `campMap` is what makes it safe to include bridges by other authors, who may label or split the camps differently. Including someone else's bridge does not make them an author of the set; the page shows each bridge's author.
5. **Cause board.** Unchanged: an independent list of statements, for rallying one side. A bridge set does **not** publish separate modified boards or a bridge board. "The modified-left platform" is the left row of the grid, and "the shared platform" is the common-ground row. Both are generated from the set and cannot drift out of sync with it. If someone wants a real board from a row, the page can offer "start a cause board from this row," which copies the statements into a normal board they own.

## What the page shows

`/bridges/:owner/:slug` (name to settle):

- The author, loudly: "Alice's hypothesis about where these camps meet."
- A grid: for each bridge (column) and camp (row), the natural statement above the modified one; the common-ground statement at the foot of each column.
- For each link the bridge needs: whether the attester has confirmed it.
- **Signer counts and funding per cell and per column only.** No headline total for the whole set. A number for "supports the package" would rebundle the issues ([not-one-vertical](../../../common-sense-politics/docs/founder/csm/not-one-vertical.md)).
- Out-of-date notices: "this camp has updated their board since this bridge was written" (comparing `naturalSource.rosterCid` with the board's latest), and "a newer version of this bridge exists."
- Opt-in to the mediator address, as now ([bridge-cluster-as-nudger.md](./bridge-cluster-as-nudger.md)).

A single bridge has its own page too: the same grid with one column.

## Authoring

- Write a bridge from scratch (today's triple flow, now sealed).
- Start a bridge set, add camps, then add columns by writing a new bridge or pasting a link to an existing one, and fill in the camp mapping.
- Wording help, attester submission and nudge publishing work per bridge, the same way they do today.

## Money and nudges

Funding and nudges stay attached to statements. No pot for a whole set or a whole bridge. Someone can still fund the meta job (maintaining a set) as its own project.

## Migrating today's clusters

A published cluster becomes a bridge set:

- Group its `modified → bridge` pairs by the bridge statement. Each group becomes one bridge, with camps taken from the modified board each statement came from, and natural statements from the `parent → modified` pairs.
- The set's camps are the cluster's parents. Its mediator is the set's author.
- Modified and bridge boards are no longer published.

Local data is disposable, so a script is optional; wiping and republishing the seeds is acceptable.

## Open questions

- URL and name: "bridge set" vs. "landscape" vs. keeping "bridge cluster" for the new object.
- Whether one bridge may appear in a set twice under different camp mappings (proposed: no).
- Whether the indexer should index bridges and sets directly, or the page should read them from IPFS and ask the indexer only for counts (proposed: the latter at first).
