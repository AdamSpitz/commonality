# How a mediator sets up “the Other Cause”

The create-bridge walkthrough used to assume the other camp already published a
cause and that you had its link. That is one path, not the only one.

**Natural** on a sealed bridge ([bridge-sets.md](/specs/product/bridge-sets.md))
means “this is that camp’s position,” not “someone else published it first.”
Duplicate causes packaging similar ideas are fine. Statements exist
independently of causes.
[ADR 0011](/specs/decisions/0011-organizer-contact-is-pull.md) already allows a
mediator to author “the other side” themselves.

This note is the product rule for that path. Do not publish it as a bridge
cluster, a modified roster, or a bridge board. Seal one bridge at
`/bridge/triple`. Author a set at `/bridges/new`. Wording help remains
[bridge-cluster-wording-help.md](./bridge-cluster-wording-help.md): one-shot
verbs, not a hosted mediation chat, and not a cluster publisher. The old
exportable cluster brief is gone.

## Two missing-parent cases

They are different objects. Do not stretch `draftModifiedPlank` to cover both.

### 1. There is a real camp, but they never published a cause

A Christian who roughly understands secular conservatives can write a thin
**stand-in**: “this is what I think that camp actually believes.” That wording
is *not* modified wording. Modified wording is “people who already support
parent *P* might also sign,” and it is sealed on the bridge, not published as
its own cause. If there is no *P*, there is nothing to sliver.

The mediator may publish the stand-in as an ordinary cause under **their own
key**, labeled as a mediator-authored stand-in, never as “Secular Conservatism
official.” Do not also publish a modified roster, a bridge board, or a cluster
that points at it.

### 2. The camp exists as statements, not as a cause

Packaging, not invention: pick existing statements and, if you need a board,
wrap a thin roster the mediator owns. A bridge cites a natural statement. It
does not point a cluster document at a roster. Near-duplicate suggestions
(below) help here. We do not operate a cause directory
([ADR 0008](/specs/decisions/0008-operated-surfaces-are-lenses.md)).

## Stand-in vs modified

| | Stand-in natural wording | Modified wording |
|---|---|---|
| Role | The camp’s position when they never published a board | A thinner wording of an *existing* parent, sealed on the bridge |
| Whose position | The other camp, as the mediator understands it | People who already support parent *P* |
| Who publishes it | Mediator, as statements they own — not a cluster parent | Mediator, as a statement on the bridge — not a separate modified board |
| Label | Loud: mediator-authored stand-in | Loud: mediator’s wording of this side |
| `draftModifiedPlank` | Does not apply (no parent texts) | Requires loaded parent planks |

A thin stand-in is not a modified cause. Forcing a modified-of-a-stand-in you
just wrote is theater. Do not implement that by publishing a cluster, a
modified roster, or `parent-to-bridge` pairs on a cluster document. Nudge path
stays parent → modified, never parent → common ground. When a real parent
board appears, cite that board from the bridge and keep the stand-in wording
as the modified statement if it still fits. Do not rewrite history.

## What the UI offers

Do not build parent slots on `/bridge/new`. That editor is gone. `/bridge/new`
only redirects to `/bridges/new`.

`/bridge/triple` seals one bridge. Each side has a label, an optional parent
statement CID, a place to write parent wording when there is no CID, and
modified wording. `/bridges/new` starts a bridge set by pasting sealed bridges
(`owner/slug` or a content id). It does not load parent cause boards into
modified rosters.

A camp with no published cause is still a first-class case: the mediator writes
that side’s wording and the authorship label says they own it.
`POST /draft-stand-in-sliver` only proposes a thin roster. The human publishes.
Do not restore the three old parent slots (paste a cause link, pick a device
cause, start a sliver) as a cluster editor.

## LLM verbs

Keep `POST /draft-modified-plank` gated on 1+ parent planks.

`POST /draft-stand-in-sliver` already exists: side label, optional bullets /
“must not caricature” / complaint, optional current draft. Returns a short
roster (title, summary, 2–4 planks) plus warnings if it sounds like the
*mediator’s* camp. Proposal only; the human publishes. It does not publish a
cluster.

The cluster export brief is gone. Do not restore it so stand-in texts can ride
along. The verbs already take stand-in and parent texts as arguments.

## Near-duplicates (not a directory)

After a stand-in plank exists, rank **candidates the client already has**
(causes on this device, loaded parent planks) by text overlap. Suggest a CID
to attach; never auto-pick “the” other movement. Implication-graph
more-popular nudges are for **signers**, not this editor. Do not add a hosted
“find the other camp” search.

## Seed

Local seed publishes a **secular-conservative** cause (its own founder key)
alongside Christianity, so the walkthrough can show both “paste a link” and
“I wrote the other sliver.”
