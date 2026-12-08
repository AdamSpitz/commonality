import assert from 'node:assert/strict';
import { encodeAbiParameters, encodeEventTopics, type Address, type Hash } from 'viem';
import { DelegatableNotesAbi } from '../../abis.js';
import type { WriteClients } from '../../utils/ethereum.js';
import { partialTakeback } from './actions.js';

const ADDRESS = '0xaaaa000000000000000000000000000000000000' as Address;
const OTHER = '0xbbbb000000000000000000000000000000000000' as Address;
const HASH = `0x${'12'.repeat(32)}` as Hash;
const contract = { address: ADDRESS, abi: DelegatableNotesAbi };
const params = { noteId: 7n, amount: 40n };

function splitLog(address = ADDRESS, fromNoteId = 7n, amount = 40n, newNoteId = 8n) {
  return {
    address,
    topics: encodeEventTopics({
      abi: DelegatableNotesAbi,
      eventName: 'NoteSplit',
      args: { fromNoteId, newNoteId },
    }),
    data: encodeAbiParameters([{ type: 'uint256' }], [amount]),
  };
}

function mockClients(status: 'success' | 'reverted', logs: ReturnType<typeof splitLog>[]) {
  return {
    walletClient: {
      account: { address: ADDRESS },
      writeContract: async () => HASH,
    },
    publicClient: {
      waitForTransactionReceipt: async ({ hash }: { hash: Hash }) => {
        assert.equal(hash, HASH);
        return { status, logs };
      },
    },
  } as unknown as WriteClients;
}

describe('partialTakeback', () => {
  it('returns the slice ID from the matching NoteSplit', async () => {
    const clients = mockClients('success', [
      splitLog(OTHER, 7n, 40n, 99n),
      splitLog(ADDRESS, 6n, 40n, 98n),
      splitLog(),
    ]);
    assert.deepEqual(await partialTakeback(clients, contract, params), { hash: HASH, sliceNoteId: 8n });
  });

  it('rejects a transaction that was mined but reverted', async () => {
    await assert.rejects(partialTakeback(mockClients('reverted', []), contract, params), /transaction reverted/);
  });

  it('rejects a successful receipt without a matching split', async () => {
    await assert.rejects(
      partialTakeback(mockClients('success', [splitLog(ADDRESS, 7n, 39n)]), contract, params),
      /Failed to find matching NoteSplit event/,
    );
  });
});
