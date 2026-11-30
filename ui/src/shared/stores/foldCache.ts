import type { ProjectAccumulator } from '@commonality/sdk/lazy-giving';
import type { ContractAddresses, SDKMachinery } from '@commonality/sdk/machinery';
import type { FoldStore, StoredFold } from '@commonality/sdk/utils';

const FOLD_CACHE_DB_NAME = 'commonality-fold-cache';
const FOLD_CACHE_DB_VERSION = 1;
const FOLD_CACHE_STORE_NAME = 'fold-accumulators';
const FOLD_CACHE_VERSION = 'v2';
const CURRENT_PROJECT_FOLD_VERSION = 1;
export const BOARD_SNAPSHOT_VERSION = 1;
export const FOLLOW_CARD_SNAPSHOT_VERSION = 1;

export interface FoldCacheRecord {
  cacheKey: string;
  foldVersion: number;
  accumulator: ProjectAccumulator;
  blockNumber: string;
  updatedAt: number;
}

export interface FoldCacheOptions {
  address: string;
  eventCacheUrl: string;
  contractAddresses: Pick<ContractAddresses, 'assuranceContractFactory'>;
  foldType: 'project';
}

export type BoardSnapshotKind = 'board-metrics' | 'aligned-list';

export interface FollowCardSnapshotKeyOptions {
  eventCacheUrl: string;
  contractAddresses: Pick<ContractAddresses, 'assuranceContractFactory'>;
  followId: string;
  statementCids: string[];
  alignmentTrustKey: string;
}

export interface FollowCardSnapshot {
  snapshotVersion: number;
  openCount: number;
  fundingLeft: string;
  unreimbursedCount: number;
  repayLeft: string;
  newProjectCount: number;
  requestCount: number;
  skillOffers: number;
  skillRequests: number;
  pledgedLabel: string;
}

export interface BoardSnapshotKeyOptions {
  eventCacheUrl: string;
  contractAddresses: Pick<ContractAddresses, 'assuranceContractFactory'>;
  kind: BoardSnapshotKind;
  statementCids: string[];
  implicationTrustKey: string;
  alignmentTrustKey: string;
  contentTrustKey: string;
  inclusionRulesKey?: string;
}

export interface BoardMetricsSnapshot {
  snapshotVersion: number;
  title: string | null;
  summary: string | null;
  totalRaised: unknown;
  remainingToThreshold: unknown;
  totalUnreimbursed: unknown;
  monthlyPledged: string;
  projectCount: number;
}

export interface AlignedListSnapshot {
  snapshotVersion: number;
  projects: unknown[];
  metadata: Record<string, unknown>;
}

interface BoardSnapshotRecord {
  cacheKey: string;
  snapshotVersion: number;
  kind: BoardSnapshotKind;
  payload: unknown;
  updatedAt: number;
}

let openDatabasePromise: Promise<IDBDatabase> | null = null;

function getCacheKey({
  address,
  eventCacheUrl,
  contractAddresses,
  foldType,
}: FoldCacheOptions): string {
  return [
    FOLD_CACHE_VERSION,
    foldType,
    eventCacheUrl,
    contractAddresses.assuranceContractFactory.toLowerCase(),
    address.toLowerCase(),
  ].join('::');
}

function getBoardSnapshotCacheKey({
  eventCacheUrl,
  contractAddresses,
  kind,
  statementCids,
  implicationTrustKey,
  alignmentTrustKey,
  contentTrustKey,
  inclusionRulesKey,
}: BoardSnapshotKeyOptions): string {
  return [
    FOLD_CACHE_VERSION,
    'board-snapshot',
    String(BOARD_SNAPSHOT_VERSION),
    kind,
    eventCacheUrl,
    contractAddresses.assuranceContractFactory.toLowerCase(),
    [...statementCids].sort().join('\0'),
    implicationTrustKey,
    alignmentTrustKey,
    contentTrustKey,
    inclusionRulesKey ?? '',
  ].join('::');
}

function toJsonValue(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_, entry) =>
      typeof entry === 'bigint' ? entry.toString() : entry,
    ),
  );
}

/** IndexedDB key material for a cause-board snapshot, or null when cache is unavailable. */
export function boardSnapshotCacheOptions(
  machinery: SDKMachinery,
  rest: Omit<BoardSnapshotKeyOptions, 'eventCacheUrl' | 'contractAddresses'>,
): BoardSnapshotKeyOptions | null {
  const factory = machinery.contractAddresses?.assuranceContractFactory;
  if (!machinery.eventCacheUrl || !factory) return null;
  return {
    eventCacheUrl: machinery.eventCacheUrl,
    contractAddresses: { assuranceContractFactory: factory },
    ...rest,
  };
}

function waitForRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => {
      resolve(request.result);
    });
    request.addEventListener('error', () => {
      reject(request.error ?? new Error('IndexedDB request failed'));
    });
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => {
      resolve();
    });
    transaction.addEventListener('abort', () => {
      reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
    });
    transaction.addEventListener('error', () => {
      reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    });
  });
}

async function openFoldCacheDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB is unavailable in this environment');
  }

  if (!openDatabasePromise) {
    openDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(FOLD_CACHE_DB_NAME, FOLD_CACHE_DB_VERSION);

      request.addEventListener('upgradeneeded', () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(FOLD_CACHE_STORE_NAME)) {
          database.createObjectStore(FOLD_CACHE_STORE_NAME, {
            keyPath: 'cacheKey',
          });
        }
      });

      request.addEventListener('success', () => {
        resolve(request.result);
      });

      request.addEventListener('error', () => {
        openDatabasePromise = null;
        reject(request.error ?? new Error('Failed to open IndexedDB'));
      });
    });
  }

  return openDatabasePromise;
}

/** IndexedDB `FoldStore` for resumable SDK folds. One database shared with project accumulators. */
export function createIndexedDbFoldStore(): FoldStore {
  return {
    async get(key: string): Promise<StoredFold | null> {
      try {
        const database = await openFoldCacheDatabase();
        const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readonly');
        const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
        const record = await waitForRequest(
          store.get(key) as IDBRequest<(StoredFold & { cacheKey: string }) | undefined>,
        );
        await waitForTransaction(transaction);
        if (!record || typeof record.version !== 'number') return null;
        return { version: record.version, cursor: record.cursor ?? null, accumulator: record.accumulator };
      } catch {
        return null;
      }
    },
    async put(key: string, value: StoredFold): Promise<void> {
      const database = await openFoldCacheDatabase();
      const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readwrite');
      const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
      await waitForRequest(store.put({ cacheKey: key, ...value, updatedAt: Date.now() }));
      await waitForTransaction(transaction);
    },
  };
}

export async function loadCachedProjectAccumulator(
  options: FoldCacheOptions
): Promise<{ accumulator: ProjectAccumulator; blockNumber: string } | null> {
  const database = await openFoldCacheDatabase();
  const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readonly');
  const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
  const record = await waitForRequest(
    store.get(getCacheKey(options)) as IDBRequest<FoldCacheRecord | undefined>
  );
  await waitForTransaction(transaction);

  if (!record) {
    return null;
  }

  if (record.foldVersion !== CURRENT_PROJECT_FOLD_VERSION) {
    return null;
  }

  const totalReceived = record.accumulator.totalReceived;

  return {
    accumulator: {
      ...record.accumulator,
      totalReceived: typeof totalReceived === 'bigint' ? totalReceived : BigInt(totalReceived),
    },
    blockNumber: record.blockNumber,
  };
}

export async function saveCachedProjectAccumulator(
  options: FoldCacheOptions,
  accumulator: ProjectAccumulator,
  blockNumber: string
): Promise<void> {
  const database = await openFoldCacheDatabase();
  const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readwrite');
  const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
  const record: FoldCacheRecord = {
    cacheKey: getCacheKey(options),
    foldVersion: accumulator.foldVersion,
    accumulator: JSON.parse(
      JSON.stringify(accumulator, (_, value) =>
        typeof value === 'bigint' ? value.toString() : value
      )
    ),
    blockNumber,
    updatedAt: Date.now(),
  };

  await waitForRequest(store.put(record));
  await waitForTransaction(transaction);
}

async function loadBoardSnapshotRecord(
  options: BoardSnapshotKeyOptions,
): Promise<BoardSnapshotRecord | null> {
  try {
    const database = await openFoldCacheDatabase();
    const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readonly');
    const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
    const record = await waitForRequest(
      store.get(getBoardSnapshotCacheKey(options)) as IDBRequest<BoardSnapshotRecord | undefined>,
    );
    await waitForTransaction(transaction);
    if (!record || record.snapshotVersion !== BOARD_SNAPSHOT_VERSION) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

async function saveBoardSnapshotRecord(
  options: BoardSnapshotKeyOptions,
  payload: unknown,
): Promise<void> {
  try {
    const database = await openFoldCacheDatabase();
    const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
    const record: BoardSnapshotRecord = {
      cacheKey: getBoardSnapshotCacheKey(options),
      snapshotVersion: BOARD_SNAPSHOT_VERSION,
      kind: options.kind,
      payload: toJsonValue(payload),
      updatedAt: Date.now(),
    };
    await waitForRequest(store.put(record));
    await waitForTransaction(transaction);
  } catch {
    // IndexedDB is a best-effort paint cache; a miss just shows the spinner.
  }
}

export async function loadBoardMetricsSnapshot(
  options: BoardSnapshotKeyOptions,
): Promise<BoardMetricsSnapshot | null> {
  const record = await loadBoardSnapshotRecord(options);
  if (!record || record.kind !== 'board-metrics') return null;
  const payload = record.payload as BoardMetricsSnapshot | null;
  if (!payload || payload.snapshotVersion !== BOARD_SNAPSHOT_VERSION) return null;
  return payload;
}

export async function saveBoardMetricsSnapshot(
  options: BoardSnapshotKeyOptions,
  snapshot: Omit<BoardMetricsSnapshot, 'snapshotVersion'>,
): Promise<void> {
  await saveBoardSnapshotRecord(options, {
    ...snapshot,
    snapshotVersion: BOARD_SNAPSHOT_VERSION,
  });
}

export async function loadAlignedListSnapshot(
  options: BoardSnapshotKeyOptions,
): Promise<AlignedListSnapshot | null> {
  const record = await loadBoardSnapshotRecord(options);
  if (!record || record.kind !== 'aligned-list') return null;
  const payload = record.payload as AlignedListSnapshot | null;
  if (!payload || payload.snapshotVersion !== BOARD_SNAPSHOT_VERSION) return null;
  return payload;
}

export async function saveAlignedListSnapshot(
  options: BoardSnapshotKeyOptions,
  snapshot: Omit<AlignedListSnapshot, 'snapshotVersion'>,
): Promise<void> {
  await saveBoardSnapshotRecord(options, {
    ...snapshot,
    snapshotVersion: BOARD_SNAPSHOT_VERSION,
  });
}

function getFollowCardSnapshotKey(options: FollowCardSnapshotKeyOptions): string {
  return [
    FOLD_CACHE_VERSION,
    'follow-card-snapshot',
    String(FOLLOW_CARD_SNAPSHOT_VERSION),
    options.eventCacheUrl,
    options.contractAddresses.assuranceContractFactory.toLowerCase(),
    options.followId,
    [...options.statementCids].sort().join('\0'),
    options.alignmentTrustKey,
  ].join('::');
}

export function followCardSnapshotOptions(
  machinery: SDKMachinery,
  rest: Omit<FollowCardSnapshotKeyOptions, 'eventCacheUrl' | 'contractAddresses'>,
): FollowCardSnapshotKeyOptions | null {
  const factory = machinery.contractAddresses?.assuranceContractFactory;
  if (!machinery.eventCacheUrl || !factory) return null;
  return {
    eventCacheUrl: machinery.eventCacheUrl,
    contractAddresses: { assuranceContractFactory: factory },
    ...rest,
  };
}

export async function loadFollowCardSnapshot(
  options: FollowCardSnapshotKeyOptions,
): Promise<FollowCardSnapshot | null> {
  try {
    const database = await openFoldCacheDatabase();
    const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readonly');
    const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
    const record = await waitForRequest(
      store.get(getFollowCardSnapshotKey(options)) as IDBRequest<{ snapshotVersion: number; payload: FollowCardSnapshot } | undefined>,
    );
    await waitForTransaction(transaction);
    if (!record || record.snapshotVersion !== FOLLOW_CARD_SNAPSHOT_VERSION) return null;
    if (record.payload?.snapshotVersion !== FOLLOW_CARD_SNAPSHOT_VERSION) return null;
    return record.payload;
  } catch {
    return null;
  }
}

export async function saveFollowCardSnapshot(
  options: FollowCardSnapshotKeyOptions,
  snapshot: Omit<FollowCardSnapshot, 'snapshotVersion'>,
): Promise<void> {
  try {
    const database = await openFoldCacheDatabase();
    const transaction = database.transaction(FOLD_CACHE_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(FOLD_CACHE_STORE_NAME);
    const payload = { ...snapshot, snapshotVersion: FOLLOW_CARD_SNAPSHOT_VERSION };
    await waitForRequest(store.put({
      cacheKey: getFollowCardSnapshotKey(options),
      snapshotVersion: FOLLOW_CARD_SNAPSHOT_VERSION,
      payload: toJsonValue(payload),
      updatedAt: Date.now(),
    }));
    await waitForTransaction(transaction);
  } catch {
    // Best-effort paint cache.
  }
}
