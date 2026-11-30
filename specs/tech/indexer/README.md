# Indexer Architecture: Client-Side Folding

The Commonality indexer uses a design pattern called **Client-Side Folding**. This is intentional and non-obvious: **the indexer is dumb on purpose**, and all the intelligence lives in the SDK.

## What It Means

The indexer is a **thin event cache**: it watches the blockchain for contract events, stores them raw, and serves application data via a simple REST API. Ponder also exposes `/graphql` for liveness/health checks, but application data access is `GET /api/events`. Replacing that Ponder sync loop is specified in [replace-ponder.md](./replace-ponder.md); the REST contract and this folding model stay. It does no aggregation, no business logic, no IPFS fetching — nothing except "store event → serve event". Finalized history for one event name is also served as immutable byte-for-byte segments at `GET /api/event-segments/...`. Those segments are the same raw logs, partitioned by block window, so a CDN can cache them. They are not derived tables.

All entity-state computation (reconstructing a project's state, computing funding totals, resolving delegation chains) happens **client-side in SDK fold functions**. The SDK fetches the raw events it needs, then folds them into typed entity state locally.

```
┌─────────────────────────────────────────┐
│  Thin Event Cache (Ponder)              │
│  - Watches chain for all contract events│
│  - Stores raw events in one DB table    │
│  - Serves them via REST: GET /api/events│
│  - No business logic, no aggregation    │
│  - No IPFS fetching, no social data     │
└─────────────────────────────────────────┘
        │
        │  GET /api/events?contractAddress=...&eventName=...&topic1=...
        ▼
┌─────────────────────────────────────────┐
│  SDK with fold functions                │
│  - Fetches raw events from the cache    │
│  - Folds them into entity state         │
│    client-side                          │
│  - Reads current state from contract    │
│    view functions where available       │
│  - Fetches IPFS content directly        │
│    from a gateway                       │
│  - Does cross-entity aggregation        │
│    (the Aligning logic)           │
└─────────────────────────────────────────┘
```

## Why

**Simplicity.** One Ponder process, one database table (`events`), one REST endpoint. No schema migrations when event *payloads* change (they live in `data` / topics). No subsystem boundaries to maintain in the indexer. Hosted deploys reuse `DATABASE_SCHEMA`; renaming that Postgres schema is a full resync, not an upgrade.

**Fold logic versioned with the SDK.** When you change how state is computed, you update the SDK — no indexer redeployment, no re-sync of derived tables.

**Dead entities cost nothing.** A project nobody visits = zero computation. Events are stored, but the SDK only folds them on demand.

**Trustless verification.** The event cache is a commodity service — anyone can run one, and clients can verify its output against the chain. No opaque server-side aggregation to trust.

## The Events Table

The indexer stores one row per on-chain event:

```
events(
  id,                        -- txHash + logIndex
  contractAddress,
  eventName,
  blockNumber, blockTimestamp,
  transactionHash, logIndex,
  topic0,                    -- event signature
  topic1, topic2, topic3,    -- indexed params
  data                       -- ABI-encoded non-indexed params
)
```

No derived tables. No joins. One row per event, forever.

## Cross-Subsystem Queries

All contract event emitters share the single event cache, including Conceptspace, LazyGiving (including its secondary-market Marketplace contracts), Delegation, Aligning, Content Funding, Subjectiv, and Mutable Refs. Cross-subsystem queries (like "total funding for cause S") are implemented as SDK functions that call other subsystems' SDK query functions — no indexer-to-indexer communication needed. For the product-level subsystem taxonomy, see [the specs overview](../README.md#subsystems).

## Fold Versioning and Upgrades

### Current state: global folds resume from a stored accumulator

`runResumableFold` (`sdk/src/utils/resumableFold.ts`) stores the accumulator and cursor for events at or before the indexer's `finalizedThrough`, then folds the unfinalized tail without saving it. The UI store is IndexedDB (`createIndexedDbFoldStore` in `ui/src/shared/stores/foldCache.ts`), attached as `machinery.foldStore`. `loadProjectWithCache` calls `getProject`, which uses that store.

Projects, standing pledges, content funding, statement browse, implication source activity, and the global delegation, note-intent, purchase-lifecycle, `RefUpdated`, and volunteer-discovery downloads all go through the runner. Volunteer discovery also stores resolved records by data id in that accumulator; a version mismatch drops them. Each stored record includes a fold version; a mismatch discards the record. Cause-board pages persist the last successful **view snapshot** (metrics + aligned-project rows), and home follow cards persist the last collapsed summary lines, so a reload can paint immediately while a live fold revalidates. Those snapshots are not fresher than the live result once it returns.

A first visit still downloads finalized history. Repeat visits fetch from the stored cursor. The project registry and statement browse run in a Web Worker. The plan is [fold-performance-plan.md](fold-performance-plan.md).

Projects that are not in the watch list are not copied here. Their history is read from a node on demand, cached briefly in the client, and repeated misses are reported for an operator to promote by hand. See [on-demand project reads](on-demand-project-reads.md).

### If/when we store accumulators: versioning is required

A stored accumulator is a snapshot of fold state at a point in time. If the fold logic changes and a client loads a stale accumulator, it will resume from a wrong base and produce wrong results. Version numbers prevent this.

The simplest approach: add a `foldVersion` constant to each fold module and embed it in the accumulator type.

```typescript
// In folds.ts
export const PROJECT_FOLD_VERSION = 1;

export interface ProjectAccumulator {
  foldVersion: typeof PROJECT_FOLD_VERSION;
  // ... rest of fields
}
```

When loading a stored accumulator, check `foldVersion === PROJECT_FOLD_VERSION`. If it doesn't match, discard and re-fold from scratch. No migration logic needed — just invalidate and recompute.

Bump the version whenever the accumulator shape changes or the fold logic changes in a way that would make a previously-saved accumulator produce wrong results when resumed. Additive changes (new fields with sensible defaults) can often be handled without a bump by using optional fields.

### What about the raw events themselves?

The raw events table is append-only and source-of-truth. It never needs migration — events are stored as emitted by the chain, and the chain is immutable. If you add a new event type to a contract, old events don't have it; old SDK versions just don't fold it. No version coordination needed.

The only case where raw event interpretation changes is if a contract's ABI changes in a backward-incompatible way (e.g. an event parameter is reordered or retyped). This would require updating the event decoder in the SDK. Old events in the cache would need to be re-decoded with the old ABI and the new events with the new ABI — or, more simply, blow away the event cache and rebuild from scratch (the indexer's standard recovery path).

### Summary

| Change | Impact | Action needed |
|--------|--------|---------------|
| Fold logic fix (no accumulator shape change) | Stored project accumulators invalid | Bump `foldVersion`; clients discard and re-fold |
| Accumulator shape change | Stored accumulators invalid | Bump `foldVersion`; clients discard and re-fold |
| New event type added to contract | None for old clients | Deploy new SDK to handle new events |
| Event ABI breaking change | Raw events misinterpreted | Update decoder; rebuild event cache if needed |

---

## Further Reading

- [shared-feed-topology.md](shared-feed-topology.md) — adopted production default: one broad pointer-only feed, with each vertical applying scope and policy in client configuration
- [operator-scoped-deployments.md](operator-scoped-deployments.md) — optional independent deployment for custom source admission, availability/organizational independence, or strong possession boundaries
- [the-graph.md](the-graph.md) — deferred alternative implementation of the shared feed; cheap to migrate because folding is client-side, but not needed to remove indexer operations from the founder launch path
- [redesign.md](redesign.md) — full history and rationale for moving to this design (the original system had ~20 derived tables, background IPFS jobs, and subsystem federation via GraphQL)
- [indexer-performance.md](indexer-performance.md) — performance analysis, including the O(N) fold cost discussion and lazy reindexing options
- [ipfs-in-indexer.md](ipfs-in-indexer.md) — why IPFS content is not cached in the indexer
