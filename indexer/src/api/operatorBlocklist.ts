/**
 * Operator blocklist for our event-store copy.
 *
 * A matching log is not written. A matching row already stored is deleted, including
 * after a wipe-and-resync. This does not erase the chain, already-published segment
 * files, or copies in browsers.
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

export type BlocklistSubject = {
  contractAddress: string;
  topic1: string | null;
  topic2: string | null;
  topic3: string | null;
};

/** Listed address: emitting contract or topic1/topic2/topic3. Listed content id: topic2 only. */
export function subjectBlocked(subject: BlocklistSubject, blocklist: OperatorBlocklist): boolean {
  if (blocklist.addresses.size === 0 && blocklist.dataIds.size === 0) return false;
  if (blocklist.addresses.has(subject.contractAddress.toLowerCase())) return true;
  if (topicMatchesAddress(subject.topic1, blocklist.addresses)) return true;
  if (topicMatchesAddress(subject.topic2, blocklist.addresses)) return true;
  if (topicMatchesAddress(subject.topic3, blocklist.addresses)) return true;
  const dataId = subject.topic2?.toLowerCase();
  return Boolean(dataId && blocklist.dataIds.has(dataId));
}

export function eventBlocked(event: RawEvent, blocklist: OperatorBlocklist): boolean {
  return subjectBlocked(event, blocklist);
}

export function withoutBlockedRows<T extends BlocklistSubject>(rows: readonly T[], blocklist: OperatorBlocklist): T[] {
  if (blocklist.addresses.size === 0 && blocklist.dataIds.size === 0) return [...rows];
  return rows.filter(row => !subjectBlocked(row, blocklist));
}

export function dataIdBlocked(dataId: string, blocklist: OperatorBlocklist): boolean {
  return blocklist.dataIds.has(dataId.toLowerCase());
}
