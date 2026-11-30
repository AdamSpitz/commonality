# Commonality SDK

Client library for interacting with the Commonality protocol. Used by integration tests and UI code.

## Notes for AI working on this code

If you modify any of this sdk code, please make sure `verifier-run automated.test-full-integration` (or top-level `npm run integration-tests`) succeeds when you're done, so the result is recorded in the verifier workspace.

## Architecture

The SDK provides two main interfaces:

1. **Actions** - Write operations (blockchain transactions)
   - `believeStatement()`, `createDelegation()`, `contributeToProject()`, etc.
   - Uses viem to interact with smart contracts

2. **Queries** - Read operations (data fetching)
   - `getStatement()`, `getUserBelief()`, `getProject()`, etc.
   - Fetches raw events from the indexer's event cache REST API, then folds them client-side into typed entity state
   - Reads current on-chain state via contract view functions (balances, thresholds, etc.)
   - Fetches IPFS content directly from a gateway

### Content identifiers

Chain-backed content identifiers use **CIDv1/base32 + raw codec + SHA-256**
(`bafkrei…`). Contracts store only the 32-byte digest; `cidToBytes32` validates
this convention and `bytes32ToCid` reconstructs it. PublishedData uses the same
encoding. JSON IPFS uploads store raw blocks, including in mock mode.

This intentionally breaks the old SDK behavior that reconstructed dag-pb CIDs
(`bafybei…`) from chain digests. Raw PublishedData digests on chain are unchanged;
old decoded-CID caches must be rebuilt. Genuine legacy dag-pb publications cannot
be converted by changing their CID prefix: republish their content as raw bytes.
Generic IPFS metadata and binary-file references remain codec-aware and may still
use dag-pb/CIDv0; they must not be passed to chain-digest conversion helpers.

### Key concepts

- **Event cache**: The indexer stores raw on-chain events in a single `events` table, served via `GET /api/events`. No business logic in the indexer.
- **Fold functions**: Pure functions in each subsystem's `folds.ts` that reconstruct entity state from raw events (e.g., `foldProject()`, `foldStatementBeliefs()`, `foldDelegationState()`).
- **Resumable folds**: `runResumableFold` in `@commonality/sdk/utils` stores a finalized accumulator (`FoldStore`) and refolds only later events. The unfinalized tail is not saved. Projects, standing pledges, content funding, statement browse, implication activity, and the global delegation, note-intent, purchase-lifecycle, RefUpdated, and volunteer-discovery downloads use it. Volunteer discovery keeps resolved records by data id in the same store. Each has a `*_FOLD_VERSION` (or a string fold id for the raw-event downloads). The UI IndexedDB store is `createIndexedDbFoldStore` on the machinery. The UI also sets `offThreadGlobalFold` so the project registry and statement browse run in a Web Worker.
- **Event decoder**: `eventDecoder.ts` re-exports per-subsystem decoders in `utils/event-decoders/`. Each decoder passes the contract ABI into viem's `decodeEventLog` (no name-only ABI scan).
- **Chain reads**: `chain-reads.ts` provides functions for reading current on-chain state via contract view functions (generated ABIs from `src/abis.ts`, plus ERC-20 metadata from `utils/erc20.ts`).
- **Conceptspace queries**: `subsystems/conceptspace/queries.ts` re-exports the split under `queries/`. Event-cache reads use `fetchEventsComplete` (page-split at the 10_000 cap) rather than treating a full page as a complete set. A global fetch that names an event and no topics also tries immutable archive segments, checks each `sha256`, and loads only the unarchived tail from `/api/events`. Topic-filtered and contract-filtered reads stay on `/api/events`. A missing manifest falls back to the page split.

## Usage

The SDK has **no flat barrel** — there is no `@commonality/sdk` root entry. Import each
piece from its subpath (the subsystem or shared layer it lives in). This keeps the public
surface legible and each consumer coupled only to what it uses.

```typescript
import { createSDKMachinery } from '@commonality/sdk/machinery';
import { createWriteClients } from '@commonality/sdk/utils';
import { getStatement, believeStatement } from '@commonality/sdk/conceptspace';
import { waitForIndexerToSyncToTxHash } from '@commonality/sdk/indexer-sync';

// Set up machinery and clients
const machinery = createSDKMachinery({
  ipfsConfig: { gatewayUrl: 'http://localhost:8080' },
  eventCacheUrl: 'http://localhost:42069',
  contractAddresses: { /* deployed addresses */ },
});
const clients = createWriteClients(privateKey, rpcUrl); // optional 3rd arg: viem chain (default hardhat)

// Perform actions
const txHash = await believeStatement(clients, beliefsContract, statementCid);

// Wait for indexer to process this transaction
await waitForIndexerToSyncToTxHash(machinery, clients.publicClient, txHash);

// Query data (now includes the latest changes)
const statement = await getStatement(machinery, statementId);
```

### Subpaths

One subpath per subsystem: `conceptspace`, `content-funding`, `delegation`,
`displayable-documents`, `fundingportals`, `identity`, `lazy-giving`, `mutable-refs`,
`nudger-publications`, `published-data`, `signer-profiles`, `subjectiv`, `project-requests`. Plus the shared
layers: `machinery` (SDK construction/config), `indexer-sync` (sync helpers), `policy-lists`
(portable policy subject validation/canonicalization, strict root/list/resolved-bundle
schemas, content-action extractors, and pure evaluation), `policy-lists/node` (the
local-file resolver and atomic bundle activation helpers), `utils` (clients, IPFS, event
decoding, currency, chain reads), `testing` (Hardhat keys, fake CIDs, mock IPFS — tests
and seed scripts only), `abis` (contract ABIs), and `node` (see below).

### Node.js helpers

For Node.js services and scripts, use the `/node` subpath to read config from environment variables:

```typescript
import { createIPFSConfigInNodeJSFromTheUsualEnvVars, createTwitterApiConfigInNodeJSFromTheUsualEnvVars } from '@commonality/sdk/node';

const machinery = createSDKMachinery({
  ipfsConfig: createIPFSConfigInNodeJSFromTheUsualEnvVars(),
  twitterApiConfig: createTwitterApiConfigInNodeJSFromTheUsualEnvVars(),
});
```

### Indexer Synchronization

When you perform blockchain actions (transactions), the indexer needs time to process the events and update its database. Use `waitForIndexerToSyncToBlockNumber()` or  `waitForIndexerToSyncToTxHash()` to ensure the indexer has caught up before querying:

```typescript
import { waitForIndexerToSyncToTxHash, waitForIndexerToSyncToBlockNumber } from '@commonality/sdk/indexer-sync';

// Option 1: Wait for indexer to process a specific transaction (just a convenience wrapper around waitForIndexerToSyncToBlockNumber)
const txHash = await someContractWrite();
await waitForIndexerToSyncToTxHash(machinery, publicClient, txHash);

// Option 2: Wait for a specific block number
const receipt = await publicClient.getTransactionReceipt({ hash: txHash });
await waitForIndexerToSyncToBlockNumber(machinery, receipt.blockNumber);
```

## Structure

  - The `subsystems/` directory is the main public API for reading data. Each subsystem has:
    - `actions.ts` — write operations (blockchain transactions, IPFS uploads)
    - `queries.ts` — query functions that fetch events, fold them, and return typed results
    - `folds.ts` — pure fold functions that reconstruct entity state from raw events
    - `types.ts` — TypeScript types for the subsystem's entities
    - `events.ts` — TypeScript types for the subsystem's decoded events
  - The `utils/` directory contains shared utilities:
    - `eventCacheClient.ts` — client for the indexer's REST API
    - `eventDecoder.ts` — ABI decoding for all event types
    - `chain-reads.ts` — on-chain view function reads
