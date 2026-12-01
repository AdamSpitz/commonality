import assert from 'node:assert/strict';
import test from 'node:test';
import { createCampaignIndexerAdapter, CAMPAIGN_ACTION_EVENTS, campaignEventMatchesAction, collapseIndexedMatches, selectBatchedBeliefMatch } from '../campaignIndexerAdapter.js';
import { cidToBytes32 } from '@commonality/sdk/utils';
import { fakeIpfsCidV1 } from '@commonality/sdk/testing';
import type { PlannedAction } from '../campaignPlanner.js';
import type { CampaignExecutionState } from '../campaignExecutor.js';

const TX = `0x${'a'.repeat(64)}` as const;
const OTHER_TX = `0x${'b'.repeat(64)}` as const;
const action: PlannedAction = { id: 'a1', sequence: 1, type: 'fund-project', actorUserId: 'u1', projectId: 'p1', amount: 10, dependsOn: [] };

test('every campaign action has an explicit real indexer event mapping', () => {
  assert.deepEqual(Object.keys(CAMPAIGN_ACTION_EVENTS).sort(), [
    'attest-alignment', 'attest-implication', 'create-bridge', 'create-bridge-board', 'create-cause', 'create-project', 'delegate-note',
    'deposit-note', 'fund-project', 'pledge-work-skill', 'publish-project-request', 'publish-statement', 'request-work-skill', 'revoke-delegation', 'set-belief', 'spend-delegated-note',
  ]);
  assert.ok(Object.values(CAMPAIGN_ACTION_EVENTS).every((names) => names.length > 0));
});

test('adapter reads chain/indexer heads and matches only the action transaction', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = (async (request: string | URL | Request) => {
    const url = String(request); requested.push(url);
    if (url === 'http://indexer.test/status') return new Response(JSON.stringify({ anvil: { block: { number: 41 } } }));
    const eventName = new URL(url).searchParams.get('eventName')!;
    return new Response(JSON.stringify({ items: [
      { id: `${eventName}-wanted`, contractAddress: '0x1', eventName, blockNumber: '40', blockTimestamp: '1', transactionHash: TX, logIndex: 0, topic0: null, topic1: null, topic2: null, topic3: null, data: '0x' },
      { id: `${eventName}-other`, contractAddress: '0x1', eventName, blockNumber: '40', blockTimestamp: '1', transactionHash: OTHER_TX, logIndex: 1, topic0: null, topic1: null, topic2: null, topic3: null, data: '0x' },
    ] }));
  }) as typeof fetch;
  try {
    const adapter = createCampaignIndexerAdapter({
      machinery: { ipfsConfig: {}, twitterApiConfig: {}, testConfig: {}, eventCacheUrl: 'http://indexer.test/api', defaultChainId: 31337, chainStatusKey: 'anvil' },
      publicClient: { getBlockNumber: async () => 43n } as never,
      derivedChecks: { getDerivedChecks: async () => [{ name: 'SDK project funding', expected: 10, actual: 10 }] },
    });
    assert.equal(await adapter.getChainHead(), 43n);
    assert.equal(await adapter.getIndexerHead(), 41n);
    const matches = await adapter.findIndexedAction(action, TX);
    assert.equal(matches.length, 1);
    assert.ok(matches[0].eventId.endsWith('-wanted'));
    assert.deepEqual(await adapter.getDerivedChecks(action), [{ name: 'SDK project funding', expected: 10, actual: 10 }]);
    assert.ok(requested.some((url) => url.includes('eventName=ERC1155Bought')));
    assert.ok(requested.some((url) => url.includes('eventName=RetroactiveDonationReceived')));
    assert.ok(requested.some((url) => url.includes('limit=10000')));
    const afterFirstLookup = requested.length;
    await adapter.findIndexedAction(action, TX);
    assert.equal(requested.length, afterFirstLookup);
  } finally { globalThis.fetch = originalFetch; }
});

test('a shared transaction matches each belief by its statement topic', () => {
  const first = fakeIpfsCidV1('statement-1');
  const second = fakeIpfsCidV1('statement-2');
  const event = (id: string, topic2: string) => ({
    id, contractAddress: '0x1', eventName: 'DirectSupport', blockNumber: '1', blockTimestamp: '1', transactionHash: TX, logIndex: 0,
    topic0: null, topic1: null, topic2, topic3: null, data: '0x',
  });
  const bindings = {
    version: 'commonality-campaign-runtime-bindings-v1' as const,
    campaignId: 'test', manifestFingerprint: 'fp', updatedAt: 'now',
    users: {}, statements: { s1: first, s2: second }, causes: {}, projects: {}, notes: {},
  };
  const belief = { ...action, type: 'set-belief' as const, statementId: 's1' };
  const logs = [event('a', cidToBytes32(first)), event('b', cidToBytes32(second))];
  assert.equal(logs.filter((log) => campaignEventMatchesAction(belief, log, bindings)).length, 1);
});

test('repeated beliefs in one batch claim one ordered event each', () => {
  const first = { ...action, id: 'belief-1', sequence: 1, type: 'set-belief' as const, statementId: 's1' };
  const second = { ...first, id: 'belief-2', sequence: 2 };
  const event = (id: string, logIndex: number) => ({
    id, contractAddress: '0x1', eventName: 'DirectSupport', blockNumber: '1', blockTimestamp: '1', transactionHash: TX, logIndex,
    topic0: null, topic1: null, topic2: null, topic3: null, data: '0x',
  });
  const execution = { actions: [
    { actionId: first.id, status: 'mined', transactionHash: TX },
    { actionId: second.id, status: 'mined', transactionHash: TX },
  ] } as CampaignExecutionState;
  const logs = [event('later', 2), event('earlier', 1)];
  assert.equal(selectBatchedBeliefMatch(first, TX, logs, [first, second], execution)[0].id, 'earlier');
  const implication = { ...action, id: 'impl-1', sequence: 1, type: 'attest-implication' as const, implication: { fromStatementId: 's1', toStatementId: 's2', evidence: 'pair' } };
  const repeat = { ...implication, id: 'impl-2', sequence: 2 };
  const implExecution = { actions: [
    { actionId: implication.id, status: 'mined', transactionHash: TX },
    { actionId: repeat.id, status: 'mined', transactionHash: TX },
  ] } as CampaignExecutionState;
  const implLogs = [event('impl-later', 4), event('impl-earlier', 3)];
  assert.equal(selectBatchedBeliefMatch(implication, TX, implLogs, [implication, repeat], implExecution)[0].id, 'impl-earlier');
  assert.equal(selectBatchedBeliefMatch(second, TX, logs, [first, second], execution)[0].id, 'later');
  assert.equal(selectBatchedBeliefMatch(first, TX, [...logs, event('extra', 3)], [first, second], execution).length, 3);
});

test('alternative proving events collapse; same-name logs stay duplicates', () => {
  const event = (eventName: string, id: string) => ({
    id, contractAddress: '0x1', eventName, blockNumber: '1', blockTimestamp: '1', transactionHash: TX, logIndex: 0,
    topic0: null, topic1: null, topic2: null, topic3: null, data: '0x',
  });
  assert.equal(collapseIndexedMatches([event('ERC1155Bought', 'a'), event('RetroactiveDonationReceived', 'b')]).length, 1);
  assert.equal(collapseIndexedMatches([event('ERC1155Bought', 'a'), event('ERC1155Bought', 'b')]).length, 2);
});

test('adapter fails closed when indexer status omits the configured chain', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({}))) as typeof fetch;
  try {
    const adapter = createCampaignIndexerAdapter({
      machinery: { ipfsConfig: {}, twitterApiConfig: {}, testConfig: {}, eventCacheUrl: 'http://indexer.test/api', chainStatusKey: 'base-sepolia' },
      publicClient: { getBlockNumber: async () => 1n } as never,
      derivedChecks: { getDerivedChecks: async () => [] },
    });
    await assert.rejects(adapter.getIndexerHead(), /no valid base-sepolia block/);
  } finally { globalThis.fetch = originalFetch; }
});
