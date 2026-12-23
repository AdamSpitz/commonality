# Cause assist

LLM-backed helpers for Commonality, defaulting to **Grok 4.5** via the xAI API:

1. **Atomizer** — turn an organizer's ordinary-language intent into independent, signable candidate planks after retrieval has failed. Commonality shows these as selectable proposals and never silently adopts them.
2. **Plank sharpener** — critique/reword a plank against the attestable + signable bar. Commonality shows any rewording as an explicit proposal, not an automatic field overwrite.
3. **Anchor drafter** — promote established planks into an explicitly enumerated disjunctive anchor.
4. **Legacy statement suggester** — preserve the main → supporting workflow for existing causes.
5. **Implication check and safety filter** — verify arrows and apply operational acceptable-use rules.
6. **Coherence check + worker attestation helpers** — construction-only roster judgment (planks match summary, no riders); separate prompt and model config from generation. The trusted [`coherence-badge-worker`](../coherence-badge-worker/) imports the binding/judgment helpers and writes positive-only badges as the **Commonality site operator** (`msg.sender`), never the founder.
7. **Mosaic-safety worker** — `node dist/mosaicSafetyWorker.js` watches `ImageAdopted` and may write a positive-only yes. It is a separate process from this HTTP service and is the only process that should hold `CAUSE_ASSIST_MOSAIC_SAFETY_ATTESTER_PRIVATE_KEY`. It loads the picture from the IPFS gateway and fails closed when those bytes are missing or do not match the CID.
8. **Bridge wording verbs** — one-shot `draft-modified-plank`, `draft-stand-in-sliver`, `draft-bridge-plank`, and `critique-triple`. These are wording help for a human-authored bridge (set), not a cluster publisher. They are not a chat and they never write a standing strategy prompt. Product intent: [`docs/founder/bridge-cluster-wording-help.md`](../docs/founder/bridge-cluster-wording-help.md), [`docs/founder/the-other-cause.md`](../docs/founder/the-other-cause.md). Author a set at `/bridges/new`; seal one bridge at `/bridge/triple` (`specs/product/bridge-sets.md`).

The three plank-first capabilities run as cause-assist-owned strategies on the shared bridge-creator statement engine. They share execution machinery and pattern techniques with bridge creation, but never its mediation strategy prompt.

Uses the shared OpenAI-compatible client from `@commonality/attester-core` (configurable `baseUrl`).

## What statements should look like

- A statement is something a supporter would sincerely say **“yes, I believe this”** to, and sign in public.
- Specific, self-contained, unambiguous — no slogans or claims that need unstated background.
- Supporting statements must be **clearly and unambiguously implied** by the main statement (subset, rephrase, safe generalization, etc.). New policy, framing, beneficiaries, or scope fail the check.

See `src/statementGuidance.ts` and the Implication Attester evaluator prompt for the full bar.

## Endpoints

| Method | Path | Body | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | — | Liveness + whether an API key is configured |
| POST | `/suggest-statements` | `{ goal, existingStatements?, count? }` | 1–5 suggestions (filtered by implication check when LLM is on) |
| POST | `/atomize` | `{ description, existingPlanks?, count? }` | Rough cause description → 1–5 independent candidate planks. Drops taxonomy / pay-the-work / slogan / heuristic-safety failures so they are never shown. |
| POST | `/sharpen-plank` | `{ plank, causeDescription? }` | Critique + optional reword against the attestable + signable bar (callers should treat `plank` as a suggestion, not auto-apply). A reword that fails the same quality gate is withheld; the original plank is returned with warnings. |
| POST | `/draft-anchor` | `{ planks[] }` | Deterministic disjunctive anchor with verbatim planks and plank→anchor check payloads |
| POST | `/suggest-mediator-scaffold` | `{ foundingStatement, name? }` | Editable mediator identity, side labels, and complete starting anchor triples; never a strategy prompt |
| POST | `/draft-modified-plank` | `{ parentPlanks[], currentDraft?, sideLabel?, mustNotConcede?, complaint?, intendedBridge? }` | One modified-plank proposal for a human wording a sealed bridge. Not a publisher. Not a chat turn. Refuses empty parents. |
| POST | `/draft-stand-in-sliver` | `{ sideLabel, bullets?, mustNotCaricature?, complaint?, currentDraft? }` | Thin roster for a camp with no published cause. Not a modified-plank call. |
| POST | `/draft-bridge-plank` | `{ modifiedSides[{ label?, planks[] }], currentDraft?, complaint? }` | One shared-platform plank from ≥2 modified sides. Strips justifications and coalition captions. |
| POST | `/critique-triple` | `{ modifiedPlanks[], bridgePlank, parentPlanks? }` | Objections (including `routing:` and `shape:`), justification-leak warnings — no rewrite. Also runs the live implication attester on each modified→bridge pair and adds `routing: attester…` objections when a pair would not bless. |
| POST | `/check-implications` | `{ mainStatement, supportingStatements[] }` | Per-pair implies / confidence / reasoning |
| POST | `/safety-check` | `{ items: [{ text, fieldLabel? }] }` | Per-item allow/deny + user-facing explanation |
| POST | `/check-coherence` | `{ rosterCid, title, summary, planks[], mediatorBlurb? }` | Positive-only construction check for a would-be roster CID (preview; no chain write; may use heuristic without an API key) |

Without an API key, the suggester uses conservative local templates, implication checks are low-confidence heuristics, the safety filter uses heuristics only, and `/check-coherence` uses a narrow heuristic (no merit judgment). The HTTP service has **no chain-write endpoint or operator private key**. The worker's imported attest helper requires an LLM judgment and never mints from a heuristic.

## Configuration

| Env | Default | Notes |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | — | Preferred LLM key; pairs with OpenRouter + `deepseek/deepseek-v4-flash-0731` |
| `XAI_API_KEY` | — | Used when `OPENROUTER_API_KEY` is unset. Do not pin `CAUSE_ASSIST_API_BASE_URL` to OpenRouter unless the OpenRouter key is also set. |
| `CAUSE_ASSIST_API_BASE_URL` | `https://openrouter.ai/api/v1` when OpenRouter is used | OpenAI-compatible base URL |
| `CAUSE_ASSIST_SUGGEST_MODEL` | production OpenRouter model (`deepseek/deepseek-v4-flash-0731`) | Suggester model id |
| `CAUSE_ASSIST_COHERENCE_MODEL` | same as safety/suggest | Roster coherence model (own slot so it is not generation's model by accident) |
| `CAUSE_ASSIST_SAFETY_MODEL` | production OpenRouter model | Safety filter model id |
| `CAUSE_ASSIST_IMPLICATION_MODEL` | same as suggest model | Implication check model id |
| `CAUSE_ASSIST_COHERENCE_ATTESTER_ADDRESS` | — | Public worker address exposed by `/health`; the HTTP process does not receive its private key |
| `PORT` / `CAUSE_ASSIST_PORT` | `3002` | HTTP port |

`GET /health` includes `coherenceAttesterAddress` so viewers can trust who authors the badge. Worker-only key/RPC/contract/read configuration is documented in [`coherence-badge-worker/README.md`](../coherence-badge-worker/README.md).

## Run (default: Docker Compose)

**Normal path:** start with the rest of the local stack. No separate host process.

```bash
# Full stack (includes cause-assist on 127.0.0.1:3002)
./scripts/services.sh --start

# Or Commonality + cause-assist only
./scripts/deploy-commonality.sh

# Health
curl -s http://127.0.0.1:3002/health
```

- Compose service name: `cause-assist` (`commonality-cause-assist` container)
- Host port: **127.0.0.1:3002** (loopback) so Vite can proxy without host npm
- In-network: `http://cause-assist:3002` (Commonality nginx `/api/cause-assist/`)

Env/keys: put `XAI_API_KEY` in repo-root `.env.secrets`, then `./scripts/setup-env.sh localhost`. Compose loads root `.env`.

### Host process (only when changing this package)

Stop the container first so port 3002 is free, then:

```bash
docker compose stop cause-assist
# from repo root — put XAI_API_KEY in .env.secrets, then regenerate .env
./scripts/setup-env.sh localhost
set -a; [ -f .env ] && source .env; set +a
npm run build --workspace=@commonality/attester-core
npm run build --workspace=@commonality/cause-assist
npm run start --workspace=@commonality/cause-assist
# or: npm run cause-assist:dev
```

Typecheck / test:

```bash
npm run typecheck --workspace=@commonality/cause-assist
npm run test --workspace=@commonality/cause-assist
```

## Legal posture notes

- Suggestions are **drafts**; the user must adopt/edit them. Publication remains the user's signed on-chain act.
- The filter is an operated-UI gate (hide / refuse to save in Commonality), not chain-level censorship.
