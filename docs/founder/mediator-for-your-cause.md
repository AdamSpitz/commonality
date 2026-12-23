# Add a mediator to your cause

A mediator watches the context you choose and proposes bridge triples: one statement for each of two founder-named sides, plus common ground both imply. Supporters see its suggestions only after opting in.

When you are bridging existing causes, the public picture is a [bridge set](/specs/product/bridge-sets.md): sealed one-topic bridges in a grid. Write one at `/bridges/new`. When the sides are not causes, seal a statement-level bridge at `/bridge/triple`. An LLM instance that names parent causes publishes the same sealed objects on its tick. See [ADR 0012](/specs/decisions/0012-mediator-is-an-address.md).

Wording help is **one-shot**, not a conversation. The verbs `draft-modified-plank`, `draft-stand-in-sliver`, `draft-bridge-plank`, and `critique-triple` only propose wording; they do not publish. Approach and rejected alternatives: [Helping a human write a bridge](./bridge-cluster-wording-help.md). You remain the publisher. Do not publish a cluster document, a modified roster, or a bridge board. The old **Copy brief** and `/bridge/new` editor are gone.

## Scaffold the instance

```bash
npm run scaffold --workspace=@commonality/bridge-creator -- \
  --founding-statement "Your cause's founding statement" \
  --name "Your cause mediator" \
  --cause-assist-url http://localhost:3002 \
  --output ../../my-mediator.json
```

When `--cause-assist-url` (or `CAUSE_ASSIST_URL`) is present, the scaffold asks the existing Commonality assistant for editable identity, side-label, and complete anchor-cluster starting points. Without it, the command remains a blank offline scaffold. Either way, the strategy prompt stays blank: the assistant never supplies the mediator's operating policy.

The generated `provisional-v1` artifact intentionally contains obvious blanks. In particular, **Commonality does not supply a default strategy prompt**. Write the policy and mediation judgment you intend to operate under, name `side_a` and `side_b`, add a few complete `side-a` / `side-b` / `common-ground` anchor clusters, and configure inspectable context sources.

Two filled-in examples are worth reading before you write your own:
`services/bridge-creator/config/csm.example.json` (a left/right mediator) and
`services/bridge-creator/config/christian-secular-conservative.example.json` (a
Christian founder bridging toward secular conservatives). The second shows what changes
when your two sides are coalition partners who distrust each other's reasons rather than
opponents who want different outcomes — most of its bridges state a shared conclusion
while letting each side keep its own justification.

The artifact names the environment variable containing the signer key; it never contains the key. Set that secret only in the runtime environment, then start with:

```bash
BRIDGE_CREATOR_MEDIATOR_CONFIG_PATH=./my-mediator.json \
OPENROUTER_API_KEY=... RPC_URL=... \
NUDGE_PUBLICATIONS_CONTRACT_ADDRESS=... MY_MEDIATOR_PRIVATE_KEY=... \
npm start --workspace=@commonality/bridge-creator
```

Set `signer_private_key_env` to `MY_MEDIATOR_PRIVATE_KEY` in the artifact for that example. Other chain, IPFS, model, scheduling, and state settings remain operational environment variables rather than founder policy.

Review reflected anchors with the same artifact:

```bash
npm run anchors --workspace=@commonality/bridge-creator -- --config ./my-mediator.json list-proposed
npm run anchors --workspace=@commonality/bridge-creator -- --config ./my-mediator.json approve <anchor-id>
```

## Publish the reusable UI blocks

In Commonality, open your cause, click **Edit**, and use the collapsed **Mediator
(optional)** panel to enter the mediator's name, description, signer address, and public
service URL. It's all-or-nothing: a half-filled mediator can't be contacted or trusted, so
the editor rejects a partial record. Publishing the roster carries that identity into the
roster document, which is what lets *followers* — who have no local copy of your cause —
see the featured bridges and get a working opt-in link. Before that identity is published,
the mediator card only appears on your own device.

A cause record may advertise the mediator's signer address, public service URL, name, and description. The reusable bridge display reads `GET /anchors?featured=true` and accepts founder labels plus an optional bundled fallback; the opt-in block creates the existing Tally `?addNudger=…` link from that cause-owned identity. Public mediator endpoints enable browser CORS by default (`BRIDGE_CREATOR_CORS_ORIGINS` can restrict origins). CSM keeps its bundled reference anchors when no service is deployed or a configured service is temporarily unavailable. Do not present a founder **attached-service** mediator without both its address and service URL (featured triples need `GET /anchors`). A published [bridge set](/specs/product/bridge-sets.md) opts in by **address alone**, not by the page — see [ADR 0012](/specs/decisions/0012-mediator-is-an-address.md).

## Honest v1 limitation

Without a live beat-agent context source, this is an **anchors-only mediator**. It can still expose curated featured bridges, but it cannot honestly claim to react to current cause activity. Add and rehearse a beat-agent before making that claim.

## Provisional schema

`provisional-v1` is deliberately provisional for one revision. The first live founder/CSM rehearsal may show that a knob should move or disappear. Do not build a registry or long-lived compatibility promise around this initial artifact yet.
