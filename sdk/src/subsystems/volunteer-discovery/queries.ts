import { getAddress, type Address } from 'viem';
import type { SDKMachinery } from '../../machinery.js';
import {
  fetchEventsComplete,
  indexerUpstreamId,
  readFinalizedThrough,
  type RawEventFromCache,
} from '../../utils/eventCacheClient.js';
import { getContractAddressesForChain } from '../../machinery.js';
import { createDefaultContentResolver } from '../published-data/calldata-resolver.js';
import { resolvePublishedContent, type ContentResolver } from '../published-data/content-resolver.js';
import { publicationPointerFromEvent } from '../published-data/event-cache.js';
import { publishedDataIdToCid } from '../published-data/id.js';
import type { PublishedDataId } from '../published-data/types.js';
import { validateDisplayableDocument } from '../displayable-documents/displayable-document.js';
import { foldStoreKey, isAtOrBeforeCursor, runResumableFold, type FoldCursor } from '../../utils/resumableFold.js';
import {
  parseVolunteerDiscoveryDocument,
  type VolunteerDiscoveryRecord,
} from './documents.js';

/** Bump when resolved-record shape or parse rules change. */
export const VOLUNTEER_DISCOVERY_FOLD_VERSION = 1;

function topicToAddress(topic: string | null): Address {
  return getAddress(`0x${topic!.slice(-40)}`);
}

function dataIdOf(event: RawEventFromCache): PublishedDataId {
  return event.topic2!.toLowerCase() as PublishedDataId;
}

function recordKey(author: string, dataId: string): string {
  return `${author.toLowerCase()}:${dataId.toLowerCase()}`;
}

interface DiscoveryAccumulator {
  records: Record<string, VolunteerDiscoveryRecord | null>;
}

interface DiscoveryEvent {
  blockNumber: string;
  logIndex: number;
  key: string;
  record: VolunteerDiscoveryRecord | null | undefined;
  retracted: boolean;
}

function position(event: DiscoveryEvent): FoldCursor {
  return { blockNumber: event.blockNumber, logIndex: event.logIndex };
}

async function resolveRecord(
  contentResolver: ContentResolver,
  event: RawEventFromCache,
): Promise<VolunteerDiscoveryRecord | null> {
  const author = topicToAddress(event.topic1);
  const dataId = dataIdOf(event);
  let bytes: Uint8Array;
  try {
    bytes = await resolvePublishedContent(
      contentResolver,
      dataId,
      [publicationPointerFromEvent(event, dataId)],
    );
  } catch {
    throw new Error('content unavailable');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!validateDisplayableDocument(raw).valid) return null;
  const parsed = parseVolunteerDiscoveryDocument(raw as Parameters<typeof parseVolunteerDiscoveryDocument>[0]);
  if (!parsed) return null;
  return { ...parsed, cid: publishedDataIdToCid(dataId), author };
}

/**
 * Every live skill pledge and skill request that names one of the statements.
 *
 * Publication pointers resume through the fold store. Resolved records are kept
 * by publisher and data id; a version mismatch drops the stored record. Topic
 * filters are not widened: this read is already unfiltered because PublishedData
 * logs carry no statement topic.
 */
export async function loadVolunteerDiscovery(
  machinery: SDKMachinery,
  statementCids: readonly string[],
  options: { contentResolver?: ContentResolver } = {},
): Promise<VolunteerDiscoveryRecord[]> {
  const wanted = new Set(statementCids);
  if (wanted.size === 0) return [];

  const chainId = machinery.defaultChainId;
  const contractAddress = getContractAddressesForChain(machinery, chainId)?.publishedData;
  const contentResolver = options.contentResolver ?? createDefaultContentResolver(machinery, { chainId });
  if (!contentResolver) return [];

  const folded = await runResumableFold<DiscoveryEvent, DiscoveryAccumulator, DiscoveryAccumulator>({
    id: 'volunteer-discovery',
    version: VOLUNTEER_DISCOVERY_FOLD_VERSION,
    key: foldStoreKey({
      chainId: chainId ?? 0,
      eventCacheUrl: machinery.eventCacheUrl ?? '',
      contracts: [contractAddress ?? ''],
      id: 'volunteer-discovery',
      version: VOLUNTEER_DISCOVERY_FOLD_VERSION,
      upstreamId: await indexerUpstreamId(machinery),
    }),
    store: machinery.foldStore,
    empty: () => ({ records: {} }),
    fetch: async cursor => {
      const fromBlock = cursor ? BigInt(cursor.blockNumber) : 0n;
      const params = { chainId, contractAddress };
      const [published, retracted, publishedFinality, retractedFinality] = await Promise.all([
        fetchEventsComplete(machinery, { ...params, eventName: 'DataPublished' }, fromBlock),
        fetchEventsComplete(machinery, { ...params, eventName: 'DataRetracted' }, fromBlock),
        readFinalizedThrough(machinery, 'DataPublished'),
        readFinalizedThrough(machinery, 'DataRetracted'),
      ]);
      let finalizedThrough = publishedFinality != null && retractedFinality != null
        ? (publishedFinality < retractedFinality ? publishedFinality : retractedFinality)
        : null;
      const fresh = [...published, ...retracted]
        .filter(event => event.topic1 && event.topic2)
        .filter(event => !cursor || !isAtOrBeforeCursor(
          { blockNumber: event.blockNumber, logIndex: event.logIndex },
          cursor,
        ))
        .sort((left, right) => {
          const blockDelta = BigInt(left.blockNumber) - BigInt(right.blockNumber);
          if (blockDelta !== 0n) return blockDelta < 0n ? -1 : 1;
          return left.logIndex - right.logIndex;
        });
      const events: DiscoveryEvent[] = [];
      for (const event of fresh) {
        const key = recordKey(topicToAddress(event.topic1), dataIdOf(event));
        if (event.eventName === 'DataRetracted') {
          events.push({ blockNumber: event.blockNumber, logIndex: event.logIndex, key, retracted: true, record: null });
          continue;
        }
        if (event.eventName !== 'DataPublished') continue;
        try {
          events.push({
            blockNumber: event.blockNumber,
            logIndex: event.logIndex,
            key,
            retracted: false,
            record: await resolveRecord(contentResolver, event),
          });
        } catch {
          // Keep later, unrelated documents visible, but do not persist a cursor
          // past the miss: its content must be retried on the next read.
          const beforeMiss = BigInt(event.blockNumber) - 1n;
          if (finalizedThrough != null && finalizedThrough > beforeMiss) finalizedThrough = beforeMiss;
        }
      }
      return { events, finalizedThrough };
    },
    position,
    step: (accumulator, events) => {
      const records = { ...accumulator.records };
      for (const event of events) {
        if (event.retracted) delete records[event.key];
        else records[event.key] = event.record ?? null;
      }
      return { records };
    },
    serialize: accumulator => accumulator,
    deserialize: raw => {
      const records = (raw as DiscoveryAccumulator | null)?.records;
      return { records: records && typeof records === 'object' ? records : {} };
    },
    finish: accumulator => accumulator,
  });

  return Object.values(folded.records).filter((record): record is VolunteerDiscoveryRecord =>
    record != null && wanted.has(record.statementCid));
}
