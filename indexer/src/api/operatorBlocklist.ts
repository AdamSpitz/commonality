/**
 * Serving-layer operator blocklist.
 *
 * Raw rows stay in the event store. Published-data says filter, don't purge:
 * a re-sync of public chain logs is not a private copy we can honestly delete,
 * and dropping arbitrary logs would make client folds lie about the chain.
 * What this does is refuse to serve a named project address or content id.
 */

import { isAddress } from "viem";
import type { RawEvent } from "./eventStore";

export type OperatorBlocklist = {
  addresses: ReadonlySet<string>;
  dataIds: ReadonlySet<string>;
};

function splitList(value: string | undefined): string[] {
  return (value ?? "").split(",").map(item => item.trim()).filter(Boolean);
}

export function operatorBlocklistFromEnv(env: NodeJS.ProcessEnv = process.env): OperatorBlocklist {
  const addresses = new Set<string>();
  for (const item of splitList(env.INDEXER_OPERATOR_BLOCK_ADDRESSES)) {
    if (!isAddress(item)) continue;
    addresses.add(item.toLowerCase());
  }
  const dataIds = new Set<string>();
  for (const item of splitList(env.INDEXER_OPERATOR_BLOCK_DATA_IDS)) {
    const normalized = item.toLowerCase();
    if (/^0x[0-9a-f]{64}$/.test(normalized)) dataIds.add(normalized);
  }
  return { addresses, dataIds };
}

function topicMatchesAddress(topic: string | null, addresses: ReadonlySet<string>): boolean {
  if (!topic || addresses.size === 0) return false;
  const normalized = topic.toLowerCase();
  if (!normalized.startsWith("0x") || normalized.length < 42) return false;
  return addresses.has(`0x${normalized.slice(-40)}`);
}

export function eventBlocked(event: RawEvent, blocklist: OperatorBlocklist): boolean {
  if (blocklist.addresses.size === 0 && blocklist.dataIds.size === 0) return false;
  if (blocklist.addresses.has(event.contractAddress.toLowerCase())) return true;
  if (topicMatchesAddress(event.topic1, blocklist.addresses)) return true;
  if (topicMatchesAddress(event.topic2, blocklist.addresses)) return true;
  if (topicMatchesAddress(event.topic3, blocklist.addresses)) return true;
  const dataId = event.topic2?.toLowerCase();
  return Boolean(dataId && blocklist.dataIds.has(dataId));
}

export function dataIdBlocked(dataId: string, blocklist: OperatorBlocklist): boolean {
  return blocklist.dataIds.has(dataId.toLowerCase());
}
