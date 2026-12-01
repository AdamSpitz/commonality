import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { MemoryFoldStore, foldStoreKey } from '../../utils/resumableFold.js';
import type { SDKMachinery } from '../../machinery.js';
import type { RawEventFromCache } from '../../utils/eventCacheClient.js';
import type { ContentResolver } from '../published-data/content-resolver.js';
import { computePublishedDataId } from '../published-data/id.js';
import { buildSkillPledgeDocument } from './documents.js';
import { loadVolunteerDiscovery, VOLUNTEER_DISCOVERY_FOLD_VERSION } from './queries.js';

const AUTHOR = '0x1111111111111111111111111111111111111111';
const STATEMENT = 'bafystatement';
const DOC_A = new TextEncoder().encode(JSON.stringify(buildSkillPledgeDocument({
  statementCid: STATEMENT, skills: ['design'], note: 'I can help',
})));
const DOC_B = new TextEncoder().encode(JSON.stringify(buildSkillPledgeDocument({
  statementCid: 'other-statement', skills: ['design'], note: 'I can help',
})));
const DATA_A = computePublishedDataId(DOC_A);
const DATA_B = computePublishedDataId(DOC_B);

function event(name: string, block: number, logIndex: number, dataId: string): RawEventFromCache {
  return {
    id: `${name}-${block}-${logIndex}`,
    contractAddress: '0x2222222222222222222222222222222222222222',
    eventName: name,
    blockNumber: String(block),
    blockTimestamp: '1700000000',
    transactionHash: `0x${'ab'.repeat(32)}`,
    logIndex,
    topic0: null,
    topic1: `0x${'0'.repeat(24)}${AUTHOR.slice(2)}`,
    topic2: dataId,
    topic3: null,
    data: '0x',
    chainId: 31337,
  };
}

function machinery(store: MemoryFoldStore): SDKMachinery {
  return {
    defaultChainId: 31337,
    eventCacheUrl: 'http://indexer.example',
    foldStore: store,
    contractAddresses: { publishedData: '0x2222222222222222222222222222222222222222' },
  } as unknown as SDKMachinery;
}

describe('loadVolunteerDiscovery resume', () => {
  const originalFetch = globalThis.fetch;
  let published: RawEventFromCache[] = [];
  let retracted: RawEventFromCache[] = [];
  let finalizedThrough = '10';
  const resolved: string[] = [];

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function installFetch() {
    resolved.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/api/sync')) {
        return new Response(JSON.stringify({
          ready: true,
          upstreamId: '',
          chains: [{
            chainId: '31337',
            chainName: 'hardhat',
            indexedThrough: '11',
            finalizedThrough: '10',
            indexedCheckpoint: '11',
            finalizedCheckpoint: '10',
          }],
        }), { status: 200 });
      }
      if (url.pathname.includes('event-segments/manifest')) {
        return new Response(JSON.stringify({ finalizedThrough, segments: [] }), { status: 200 });
      }
      const name = url.searchParams.get('eventName');
      const items = name === 'DataRetracted' ? retracted : published;
      return new Response(JSON.stringify({ items }), { status: 200 });
    }) as typeof fetch;
  }

  const resolver: ContentResolver = {
    resolve: async (pointer) => {
      resolved.push(pointer.dataId.toLowerCase());
      if (pointer.dataId.toLowerCase() === DATA_B) return DOC_B;
      if (pointer.dataId.toLowerCase() === DATA_A) return DOC_A;
      return null;
    },
  };

  it('shows later records while retrying an unavailable unrelated publication', async () => {
    installFetch();
    const unavailable = `0x${'cd'.repeat(32)}`;
    published = [event('DataPublished', 9, 0, unavailable), event('DataPublished', 10, 0, DATA_A)];
    retracted = [];
    finalizedThrough = '10';
    const store = new MemoryFoldStore();
    const first = await loadVolunteerDiscovery(machinery(store), [STATEMENT], { contentResolver: resolver });
    assert.equal(first.length, 1);
    assert.ok(resolved.includes(unavailable));

    resolved.length = 0;
    const second = await loadVolunteerDiscovery(machinery(store), [STATEMENT], { contentResolver: resolver });
    assert.equal(second.length, 1);
    assert.ok(resolved.includes(unavailable));
  });

  it('matches a from-scratch fold after a boundary block and drops a version mismatch', async () => {
    installFetch();
    published = [event('DataPublished', 10, 0, DATA_A)];
    retracted = [];
    finalizedThrough = '10';
    const store = new MemoryFoldStore();
    const first = await loadVolunteerDiscovery(machinery(store), [STATEMENT], { contentResolver: resolver });
    assert.equal(first.length, 1);
    assert.equal(resolved.length, 1);

    published = [event('DataPublished', 10, 0, DATA_A), event('DataPublished', 10, 1, DATA_B)];
    const resumed = await loadVolunteerDiscovery(machinery(store), [STATEMENT, 'other-statement'], { contentResolver: resolver });
    assert.equal(resolved.length, 2);
    assert.deepEqual(resumed.map(record => record.statementCid).sort(), [STATEMENT, 'other-statement']);

    const fresh = new MemoryFoldStore();
    resolved.length = 0;
    const fromScratch = await loadVolunteerDiscovery(machinery(fresh), [STATEMENT, 'other-statement'], { contentResolver: resolver });
    assert.equal(fromScratch.length, resumed.length);
    assert.deepEqual(
      fromScratch.map(record => record.cid).sort(),
      resumed.map(record => record.cid).sort(),
    );

    const key = foldStoreKey({
      chainId: 31337,
      eventCacheUrl: 'http://indexer.example',
      contracts: ['0x2222222222222222222222222222222222222222'],
      id: 'volunteer-discovery',
      version: VOLUNTEER_DISCOVERY_FOLD_VERSION,
    });
    const stored = await store.get(key);
    assert.equal(stored?.version, VOLUNTEER_DISCOVERY_FOLD_VERSION);
    await store.put(key, { version: 0, cursor: stored!.cursor, accumulator: { records: {} } });
    resolved.length = 0;
    const rebuilt = await loadVolunteerDiscovery(machinery(store), [STATEMENT], { contentResolver: resolver });
    assert.equal(rebuilt.length, 1);
    assert.equal(resolved.length, 2);
  });
});
