# Helping a human write a bridge

**Superseded object (2026-12-22).** Do not build or publish a bridge cluster, a modified cause board, or a bridge board. The published objects are a sealed bridge and a bridge set ([bridge-sets.md](/specs/product/bridge-sets.md)). Author a set at `/bridges/new`. Wording help still applies per bridge: one modified wording per camp, still sounding like that camp. The cluster editor (`/bridge/new`) is gone.

How Commonality helps an organizer author a bridge without Commonality becoming the mediator.

Status: **approach settled (2026-08-19)** for the wording help; the cluster editor is gone. The cluster *shape* in [bridge-causes.md](/specs/product/bridge-causes.md) is historical. The scheduled AI mediator is a different **runtime** ([bridge-creator](/specs/product/bridge-creator.md), [mediator-for-your-cause.md](./mediator-for-your-cause.md)), not a different listener object — subscribers opt into an address ([ADR 0012](/specs/decisions/0012-mediator-is-an-address.md), [bridge-cluster-as-nudger.md](/specs/product/bridge-cluster-as-nudger.md)). Statement-level triples without parent causes: `/bridge/triple`.

## The job

A person already has two camps in mind — e.g. practising Christians and secular conservatives — and wants wording for a sealed bridge ([bridge-sets.md](/specs/product/bridge-sets.md)):

- one **modified** wording per camp (thinner sliver; still sounds like that camp)
- one **common-ground** statement each modified wording independently and obviously implies
- plank-to-plank pairs for the implication attester
- loud authorship under the *mediator’s* key, not the parent founder’s

That is not a modified cause board, a bridge board, or a cluster document. Seal one bridge at `/bridge/triple`. Author a set at `/bridges/new`. The organizer will not get the wording right on the first try. An LLM can help with the back-and-forth. **The human remains the publisher.** The verbs below only propose wording.

## What we are not building

**Not a hosted mediation chat.** A long-lived “walk me through mediating these two sides” thread would:

- make Commonality the author of bridge *policy* (rejected in [bridge-building-for-founders.md](/specs/product/bridge-building-for-founders.md): we ship the engine; they write the strategy)
- put parent-cause text and organizer complaints in the same unbounded prompt as instructions (prompt injection)
- store the rehearsal — the most sensitive material (“where this camp actually stops”)
- invite jailbreak into a general assistant and an unbounded token bill

Payment does not fix those. `POST /chat` is out of scope.

**Not “go read our docs and ask ChatGPT.”** That is the right *custody* instinct (their subscription, their transcript) and a lame *product*. An unconstrained model writes a mushy middle the implication attester will refuse and neither camp will sign.

**Not the in-cause mediator service.** Attaching name / signer / service URL to a roster is how a *running* `bridge-creator` instance appears to followers. Writing a bridge set by hand does not deploy that service, and the service does not replace `/bridges/new` or `/bridge/triple`. Do not collapse the two under one unlabeled “Mediator” wizard. Do not restore the cluster editor.

**Not teaching the mental model via LLM.** “What is modified wording?” is UI copy on `/bridge/triple`. Putting that lesson in a chat is how we accidentally become the policy author. Do not rebuild a modified-column cluster editor to teach it.

## What we are building

One-shot wording help. Each call is a proposal. There is no server-side thread, and nothing here publishes.

The old `/bridge/new` **Copy brief** exported the current cluster and required `commonality.bridge-cluster-patch.v1`. That editor, that brief, and that schema are gone. Do not restore them, and do not put the brief back on `/bridges/new` as a cluster patch. `/bridge/new` only redirects to `/bridges/new`.

### Hosted one-shot verbs (same class as plank sharpening)

cause-assist endpoints — proposals, never auto-applied, never a standing strategy prompt, never a publisher. They help a human word a bridge set. They do not publish a cluster.

| Verb | Purpose |
|---|---|
| `POST /draft-modified-plank` | One modified plank from parent texts + optional “must not concede” / complaint / intended bridge. Refuses empty parents. |
| `POST /draft-stand-in-sliver` | Thin roster for a camp that has no published cause yet (title, summary, planks). Not a modified-plank call. |
| `POST /draft-bridge-plank` | One shared plank from ≥2 sides (modified wording, or stand-in planks when modified is skipped); strip justifications and coalition captions |
| `POST /critique-triple` | Objections (`routing:`, `shape:`) and justification-leak warnings only — no rewrite. Optional parent texts. |

`ui/src/commonality/components/BridgeClusterAssist.tsx` and `ui/src/commonality/lib/bridgeAssistBrief.ts` are gone. Do not recreate them. Verb implementation: `cause-assist/src/bridgeSetAssist.ts` (wording help only, not a publisher).

A later **BYOK in-page chat** (their key, our system prompt, we hold no transcript) is an escape hatch if founders demand it. It is not v1.

## How to tell the two products apart

| | Human-authored bridge set | Founder-operated mediator service |
|---|---|---|
| Durable object | Sealed bridge + bridge set | Nudger address + featured anchors |
| Who writes text | Organizer (optionally with one-shot help) | Scheduled synthesizer under *their* strategy prompt |
| Commonality entry | `/bridges/new`, `/bridge/triple` | Cause Edit → Mediator fields |
| LLM role | Wording proposals / critique | Ongoing synthesis from beat context |

Do not publish a cluster document, a modified roster, or a bridge board for either column.

## Editor notes (do not paper over)

These are not “add a chat”, and not a backlog to restore the cluster editor:

- Discoverability is a cause’s **Bridges → Start a bridge set** (`/bridges/new`), not Home. One bridge is `/bridge/triple`. Do not add a home wizard to “fix” that.

The old cluster editor settled paste-a-cause-link, a thin sliver, skip-modified-on-a-stand-in, and `draft-stand-in-sliver` (see [the-other-cause.md](./the-other-cause.md)). That editor is gone. Do not restore `/bridge/new` to get those slots back. The verbs remain wording help only.

## Checks

- `npm test --workspace=@commonality/cause-assist`
- `npm test --workspace=commonality-ui -- src/lib/nearDuplicatePlanks.test.ts`

Do not recreate `bridgeAssistBrief.test.ts`, `bridgeCluster.test.ts`, or `BridgeClusterAssist.test.tsx`. Those files left with the cluster editor.

After changing cause-assist HTTP, rebuild the Compose service (`docker compose build cause-assist && docker compose up -d cause-assist`). Vite on `:5174` picks up the SPA without that rebuild.
