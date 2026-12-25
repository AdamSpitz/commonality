import assert from "node:assert/strict";
import test from "node:test";
import { dataIdBlocked, eventBlocked, operatorBlocklistFromEnv } from "./operatorBlocklist";
import type { RawEvent } from "./eventStore";

const DATA_ID = `0x${"ab".repeat(32)}`;
const PROJECT = "0x1111111111111111111111111111111111111111";

function event(partial: Partial<RawEvent>): RawEvent {
  return {
    id: "1",
    chainId: 31337,
    contractAddress: "0x2222222222222222222222222222222222222222",
    eventName: "DataPublished",
    blockNumber: 1n,
    blockTimestamp: 1n,
    transactionHash: `0x${"00".repeat(32)}`,
    logIndex: 0,
    topic0: null,
    topic1: null,
    topic2: null,
    topic3: null,
    data: null,
    ...partial,
  };
}

test("operator blocklist refuses a listed content id and project address", () => {
  const blocklist = operatorBlocklistFromEnv({
    INDEXER_OPERATOR_BLOCK_ADDRESSES: PROJECT,
    INDEXER_OPERATOR_BLOCK_DATA_IDS: DATA_ID,
  });
  assert.equal(dataIdBlocked(DATA_ID, blocklist), true);
  assert.equal(eventBlocked(event({ topic2: DATA_ID }), blocklist), true);
  assert.equal(eventBlocked(event({
    contractAddress: PROJECT,
  }), blocklist), true);
  assert.equal(eventBlocked(event({
    topic1: `0x${PROJECT.slice(2).padStart(64, "0")}`,
  }), blocklist), true);
  assert.equal(eventBlocked(event({
    topic3: `0x${PROJECT.slice(2).padStart(64, "0")}`.toUpperCase(),
  }), blocklist), true);
  assert.equal(eventBlocked(event({ topic1: DATA_ID }), blocklist), false);
  assert.equal(eventBlocked(event({ topic2: "0xabc" }), blocklist), false);
  assert.equal(eventBlocked(event({}), blocklist), false);
});
