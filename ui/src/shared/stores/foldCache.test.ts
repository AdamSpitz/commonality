import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_FOLD_VERSION, type ProjectAccumulator } from '@commonality/sdk/lazy-giving';

const originalIndexedDB = globalThis.indexedDB;

type Listener = () => void;

class FakeEventTarget {
  private listeners = new Map<string, Listener[]>();

  addEventListener(type: string, listener: Listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
}

class FakeRequest<T> extends FakeEventTarget {
  result!: T;
  error: Error | null = null;
}

class FakeTransaction extends FakeEventTarget {
  error: Error | null = null;

  constructor(private records: Map<string, unknown>) {
    super();
  }

  objectStore(_name: string) {
    return new FakeObjectStore(this.records, this);
  }
}

class FakeObjectStore {
  constructor(
    private records: Map<string, unknown>,
    private transaction: FakeTransaction
  ) {}

  get(key: string) {
    const request = new FakeRequest<unknown>();

    queueMicrotask(() => {
      request.result = this.records.get(key);
      request.dispatch('success');
      setTimeout(() => {
        this.transaction.dispatch('complete');
      }, 0);
    });

    return request;
  }

  put(record: { cacheKey: string }) {
    const request = new FakeRequest<string>();

    const serialized = JSON.stringify(record, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    );

    queueMicrotask(() => {
      this.records.set(record.cacheKey, JSON.parse(serialized));
      request.result = record.cacheKey;
      request.dispatch('success');
      setTimeout(() => {
        this.transaction.dispatch('complete');
      }, 0);
    });

    return request;
  }
}

class FakeDatabase {
  readonly objectStoreNames;

  constructor(private stores: Map<string, Map<string, unknown>>) {
    this.objectStoreNames = {
      contains: (name: string) => this.stores.has(name),
    };
  }

  createObjectStore(name: string, _options: { keyPath: string }) {
    const records = new Map<string, unknown>();
    this.stores.set(name, records);
    return new FakeObjectStore(records, new FakeTransaction(records));
  }

  transaction(name: string, _mode: string) {
    const records = this.stores.get(name);

    if (!records) {
      throw new Error(`Unknown object store: ${name}`);
    }

    return new FakeTransaction(records);
  }
}

class FakeIndexedDBFactory {
  private databases = new Map<string, FakeDatabase>();

  open(name: string, _version: number) {
    const request = new FakeRequest<FakeDatabase>();

    queueMicrotask(() => {
      let database = this.databases.get(name);

      if (!database) {
        database = new FakeDatabase(new Map());
        this.databases.set(name, database);
        request.result = database;
        request.dispatch('upgradeneeded');
      } else {
        request.result = database;
      }

      request.dispatch('success');
    });

    return request;
  }
}

function createCacheOptions(cacheBuster: string) {
  return {
    address: '0xAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCd',
    eventCacheUrl: `http://localhost:42069/api/${cacheBuster}`,
    contractAddresses: {
      assuranceContractFactory: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const,
    },
    foldType: 'project' as const,
  };
}

describe('foldCache', () => {
  beforeEach(() => {
    vi.resetModules();
    globalThis.indexedDB = new FakeIndexedDBFactory() as unknown as IDBFactory;
  });

  it('round-trips cached project accumulators and normalizes the lookup key', async () => {
    const { loadCachedProjectAccumulator, saveCachedProjectAccumulator } = await import(
      './foldCache'
    );
    const options = createCacheOptions('roundtrip');

    expect(await loadCachedProjectAccumulator(options)).toBeNull();

    const accumulator = {
      foldVersion: PROJECT_FOLD_VERSION,
      id: '0xAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCd',
      erc1155Address: '0x1111111111111111111111111111111111111111',
      recipient: '0x2222222222222222222222222222222222222222',
      conditionAddress: '0x3333333333333333333333333333333333333333',
      metadataCid: 'QmTest123',
      createdAt: '1234567890',
      blockNumber: '123',
      totalReceived: 1000000000000000000n,
    } as ProjectAccumulator;

    await saveCachedProjectAccumulator(options, accumulator, '123');

    await expect(
      loadCachedProjectAccumulator({
        ...options,
        address: options.address.toLowerCase(),
        contractAddresses: {
          assuranceContractFactory:
            options.contractAddresses.assuranceContractFactory.toUpperCase() as `0x${string}`,
        },
      })
    ).resolves.toEqual({
      accumulator: {
        ...accumulator,
        totalReceived: accumulator.totalReceived,
      },
      blockNumber: '123',
    });
  });

  it('keeps cache entries isolated by event cache url and contract addresses', async () => {
    const { loadCachedProjectAccumulator, saveCachedProjectAccumulator } = await import(
      './foldCache'
    );
    const options = createCacheOptions('isolation');

    const accumulator = {
      foldVersion: PROJECT_FOLD_VERSION,
      id: '0xAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCd',
      erc1155Address: '',
      recipient: '',
      conditionAddress: null,
      metadataCid: undefined,
      createdAt: undefined,
      blockNumber: undefined,
      totalReceived: 0n,
    } as ProjectAccumulator;

    await saveCachedProjectAccumulator(options, accumulator, '123');

    await expect(
      loadCachedProjectAccumulator({
        ...options,
        eventCacheUrl: `${options.eventCacheUrl}/different`,
      })
    ).resolves.toBeNull();

    await expect(
      loadCachedProjectAccumulator({
        ...options,
        contractAddresses: {
          assuranceContractFactory: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        },
      })
    ).resolves.toBeNull();
  });

  it('round-trips cause-board snapshots isolated by trust fingerprint', async () => {
    const {
      boardSnapshotCacheOptions,
      loadAlignedListSnapshot,
      loadBoardMetricsSnapshot,
      saveAlignedListSnapshot,
      saveBoardMetricsSnapshot,
    } = await import('./foldCache');

    const machinery = {
      eventCacheUrl: 'http://localhost:42069/api/board',
      contractAddresses: {
        assuranceContractFactory: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
    };
    const metricsKey = boardSnapshotCacheOptions(machinery as never, {
      kind: 'board-metrics',
      statementCids: ['QmB', 'QmA'],
      implicationTrustKey: '0x1',
      alignmentTrustKey: '0x2',
      contentTrustKey: '0x3',
    });
    const listKey = boardSnapshotCacheOptions(machinery as never, {
      kind: 'aligned-list',
      statementCids: ['QmA', 'QmB'],
      implicationTrustKey: '0x1',
      alignmentTrustKey: '0x2',
      contentTrustKey: '0x3',
    });
    expect(metricsKey).not.toBeNull();
    expect(listKey).not.toBeNull();

    await saveBoardMetricsSnapshot(metricsKey!, {
      title: 'Garden',
      summary: 'Grow food',
      totalRaised: [{ symbol: 'ETH', amount: '1' }],
      remainingToThreshold: [],
      totalUnreimbursed: [],
      monthlyPledged: '5',
      projectCount: 2,
    });
    await saveAlignedListSnapshot(listKey!, {
      projects: [{ projectAddress: '0xabc', totalReceived: '1' }],
      metadata: { '0xabc': { name: 'Beds' } },
    });

    await expect(loadBoardMetricsSnapshot(metricsKey!)).resolves.toMatchObject({
      title: 'Garden',
      projectCount: 2,
      monthlyPledged: '5',
    });
    await expect(loadAlignedListSnapshot(listKey!)).resolves.toMatchObject({
      projects: [{ projectAddress: '0xabc', totalReceived: '1' }],
      metadata: { '0xabc': { name: 'Beds' } },
    });

    const otherTrust = boardSnapshotCacheOptions(machinery as never, {
      kind: 'board-metrics',
      statementCids: ['QmA', 'QmB'],
      implicationTrustKey: '0x1',
      alignmentTrustKey: '0xother',
      contentTrustKey: '0x3',
    });
    await expect(loadBoardMetricsSnapshot(otherTrust!)).resolves.toBeNull();
    await expect(loadAlignedListSnapshot(metricsKey!)).resolves.toBeNull();

    const scopedList = boardSnapshotCacheOptions(machinery as never, {
      kind: 'aligned-list',
      statementCids: ['QmA', 'QmB'],
      implicationTrustKey: '0x1',
      alignmentTrustKey: '0x2',
      contentTrustKey: '0x3',
      inclusionRulesKey: JSON.stringify({ geographic: { within: ['Ontario', 'Canada'] } }),
    });
    await expect(loadAlignedListSnapshot(scopedList!)).resolves.toBeNull();
  });

  it('returns null when foldVersion mismatches', async () => {
    const { loadCachedProjectAccumulator, saveCachedProjectAccumulator } = await import(
      './foldCache'
    );
    const options = createCacheOptions('version-mismatch');

    const accumulator = {
      foldVersion: 2 as const,
      id: '0xAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCdEfAbCd',
      erc1155Address: '',
      recipient: '',
      conditionAddress: null,
      metadataCid: undefined,
      createdAt: undefined,
      blockNumber: undefined,
      totalReceived: 0n,
    } as unknown as ProjectAccumulator;

    await saveCachedProjectAccumulator(options, accumulator, '123');

    const loaded = await loadCachedProjectAccumulator(options);
    expect(loaded).toBeNull();
  });

  it('drops a follow-card snapshot whose version does not match', async () => {
    const { followCardSnapshotOptions, loadFollowCardSnapshot, saveFollowCardSnapshot } = await import('./foldCache');
    const options = followCardSnapshotOptions({
      eventCacheUrl: 'http://localhost:42069',
      contractAddresses: { assuranceContractFactory: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    } as never, {
      followId: 'cause:food',
      statementCids: ['QmB', 'QmA'],
      alignmentTrustKey: '0x1',
    });
    expect(options).not.toBeNull();
    await saveFollowCardSnapshot(options!, {
      openCount: 2,
      fundingLeft: '1 ETH',
      unreimbursedCount: 1,
      repayLeft: '0.5 ETH',
      newProjectCount: 1,
      requestCount: 3,
      skillOffers: 4,
      skillRequests: 5,
      pledgedLabel: '9 USDC/month',
    });
    await expect(loadFollowCardSnapshot(options!)).resolves.toMatchObject({ openCount: 2, requestCount: 3 });

    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('commonality-fold-cache', 1);
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(request.error));
    });
    const key = [
      'v2', 'follow-card-snapshot', '1', options!.eventCacheUrl,
      options!.contractAddresses.assuranceContractFactory,
      'cause:food', 'QmA\0QmB', '0x1',
    ].join('::');
    const tx = database.transaction('fold-accumulators', 'readwrite');
    tx.objectStore('fold-accumulators').put({ cacheKey: key, snapshotVersion: 0, payload: { snapshotVersion: 0 } });
    await new Promise<void>((resolve) => tx.addEventListener('complete', () => resolve()));
    await expect(loadFollowCardSnapshot(options!)).resolves.toBeNull();
  });

  afterEach(() => {
    globalThis.indexedDB = originalIndexedDB;
  });
});
