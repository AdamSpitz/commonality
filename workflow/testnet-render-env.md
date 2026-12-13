# Testnet Render environment values

Copy these non-secret values into Render `sync: false` fields when the dashboard asks for them. Secrets/private keys still come from `.env.secrets` and `deployments/operator-addresses.env`. For Render *API* operations (logs, env updates, restart) source gitignored `.env.render` (`RENDER_API_KEY`). See [deployment.md](./deployment.md).

## RPC naming and migration (2026-11-09)

`RPC_URL` is the canonical generic backend chain endpoint. It replaces `ETHEREUM_RPC_URL` in code, generated secrets, and deployment templates. Before deploying this change, copy the existing secret value to `RPC_URL` on the service-host bundles and platform API (and in local gitignored env files). The old generic name is no longer read. No dashboard secrets are migrated by a git change. Keep the old dashboard key until rollout succeeds, then remove it. Deploy/resume only with operator approval.

Chain-specific source settings (`BASE_SEPOLIA_RPC_URL`, `MAINNET_RPC_URL`, Ponder's chain-ID keys) and explicit per-service overrides remain distinct; they are not extra names for the generic default.

## Indexer (`commonality-indexer`)

`PONDER_RPC_URL_84532` is `sync: false`. Paste the Alchemy (or other archive-capable) Base Sepolia URL from `.env` / `BASE_SEPOLIA_RPC_URL`. `scripts/generate-render-secrets.mjs` emits this block. Public `https://sepolia.base.org` prunes below ~45_000_000 and will crash the indexer while `START_BLOCK` is 42768673. After changing the URL, trigger a deploy (`deploy_only` is enough), not only a restart. See [deployment.md](./deployment.md#indexer-on-render).

`commonality-alignment-trust-bootstrap`, `commonality-coherence-badge-worker`, and `commonality-published-data-ipfs-mirror` use the same Alchemy monthly fuse. On that 429 they log once, leave the cursor unmoved, and stay running while they back off from 1 minute to 6 hours. A short compute-unit burst waits 5 seconds. A wrong chain id or missing key still exits. Render only suspends them after repeated non-zero exits, so a process that is already suspended for crash-looping still needs a manual resume after this build is deployed.

## PublishedData IPFS mirror (`commonality-published-data-ipfs-mirror`)

The blueprint supplies the Base Sepolia chain ID, PublishedData address/start block, cursor disk, polling settings, and a private Kubo service with a persistent 10 GB repository. Set this dashboard value before deploying:

```env
RPC_URL=...  # Base Sepolia RPC retaining full transaction bodies/calldata
```

The worker does not need a wallet or private key. Kubo is a Render private service with no public endpoint or browser CORS; the worker reaches it at `http://commonality-published-data-ipfs:10000`. Applying the blueprint creates two paid persistent disks (10 GB for Kubo and 1 GB for the cursor), so confirm the resulting Render cost. Increase and monitor the Kubo disk as its pinset grows.

After deploy, confirm the worker logs show chain ID `84532`, then check that `/data/published-data-ipfs-mirror.base-sepolia.json` advances toward chain head minus 12 confirmations and that no recovery/pin errors repeat.

## Platform API (`commonality-platform-api`)

```env
CORS_ALLOWED_ORIGINS=https://testnet.commonality.works,https://lazygiving.testnet.commonality.works,https://tally.testnet.commonality.works,https://content-funding.testnet.commonality.works,https://civility.testnet.commonality.works,https://common-sense-majority.testnet.commonality.works
CLAIM_PAGE_BASE_URL=https://content-funding.testnet.commonality.works/#/claim
```

`CORS_ALLOWED_ORIGINS` must be either `*` or explicit bare origins. The parser does not support `https://*.testnet.commonality.works`. After the public-surface CORS change, that list gates `/onramp/*` only. Do not append a vertical hostname such as `https://civility.works` so its browser can call resolve or sponsored gas; those routes allow any origin. A restart does not pick up env, and this CORS change itself needs a deploy of `commonality-platform-api`.

The nested `*.testnet.commonality.eth.limo` origins are not operational browser URLs and are not in this allowlist. As of 2026-06-01, eth.limo fails TLS handshakes for our nested testnet ENS names even with valid resolver/contenthash records; see `workflow/deployment.md` before spending mainnet gas re-testing this.

## Attester service (`commonality-service-host-attesters`)

Generate most copy-paste values with:

```bash
./scripts/setup-testnet-ai-policy.mjs --alignment-topic-statement-cid=<CID>
```

Then copy these from `.env.secrets` / `deployments/operator-addresses.env` into Render sync:false fields:

```env
ALIGNMENT_TOPIC_STATEMENT_CID=...
CONTENT_ATTESTER_NAME=noninflammatory-neutral
CONTENT_ATTESTER_PROMPT_TEMPLATE=...
BEAT_AGENT_PRIVATE_KEY=...
BEAT_AGENT_PAYMENT_ADDRESS=...
BEAT_AGENT_TRUSTED_FINDER_KEY=...
BEAT_MEMORY_BEAT_DEFINITION_JSON=...
BEAT_AGENT_PROMPT_TEMPLATE=...
X_API_BEARER_TOKEN=...
```

The remaining beat-memory and beat-agent US-politics rehearsal defaults are in `render.yaml`.

## Worker service (`commonality-service-host-workers`)

These are already set as non-secret defaults in `render.yaml`, but keep them here for verification:

```env
INDEXER_URL=https://commonality-indexer.onrender.com
EVENT_CACHE_URL=https://commonality-indexer.onrender.com
PLATFORM_API_URL=https://commonality-platform-api.onrender.com
CONTENT_FINDER_PLATFORM_API_URL=https://commonality-platform-api.onrender.com
CONTENT_FINDER_SUBMISSIONS_API_URL=https://commonality-platform-api.onrender.com/content-submission
CONTENT_FINDER_ATTESTER_URL=https://commonality-service-host-attesters.onrender.com/content-attester
IMPLICATION_FINDER_ATTESTER_URL=https://commonality-service-host-attesters.onrender.com/implication-attester
RECURRING_PLEDGE_SCHEDULER_ENABLED=true
RECURRING_PLEDGE_SCHEDULER_CHAIN=base-sepolia
RECURRING_PLEDGE_SCHEDULER_EVENT_CACHE_URL=https://commonality-indexer.onrender.com
RECURRING_PLEDGE_SCHEDULER_POLL_INTERVAL_MS=60000
```

Recurring pledge scheduler runtime verification checklist after the recurring contract is deployed and `deployments/base-sepolia.env` contains `RECURRING_PLEDGES_ADDRESS`:

1. Copy `RECURRING_PLEDGE_SCHEDULER_PRIVATE_KEY` from `.env.secrets` into the worker service secret env and fund `RECURRING_PLEDGE_SCHEDULER_ADDRESS` on Base Sepolia.
2. Set `RECURRING_PLEDGE_SCHEDULER_RPC_URL` to the Base Sepolia RPC URL.
3. Flip `RECURRING_PLEDGE_SCHEDULER_ENABLED=true` and redeploy `commonality-service-host-workers`.
4. Check worker logs for absence of `[recurring-pledge-scheduler] tick failed`; then create a short-period test pledge or advance a local/rehearsal pledge and confirm a `StandingPledgeExecuted` event appears through the indexer event cache.

## UI build / local deployment env

These have been written to `.env.secrets` for `scripts/setup-env.sh` and `scripts/deploy-testnet.sh`:

```env
EVENT_CACHE_URL=https://commonality-indexer.onrender.com
PLATFORM_API_URL=https://commonality-platform-api.onrender.com
CORS_ALLOWED_ORIGINS=https://testnet.commonality.works,https://lazygiving.testnet.commonality.works,https://tally.testnet.commonality.works,https://content-funding.testnet.commonality.works,https://civility.testnet.commonality.works,https://common-sense-majority.testnet.commonality.works
CLAIM_PAGE_BASE_URL=https://content-funding.testnet.commonality.works/#/claim
```
