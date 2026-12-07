import assert from 'assert';
import { foldDelegationState, foldNote } from './folds.js';
import type { DelegationEvent } from './folds.js';
import type { NoteCreatedEvent, NoteDelegatedEvent, NoteSplitEvent, NoteRevokedEvent } from './events.js';

const ALICE = '0x1111111111111111111111111111111111111111' as const;
const BOB = '0x2222222222222222222222222222222222222222' as const;
const CAROL = '0x3333333333333333333333333333333333333333' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;
const TOKEN = '0x4444444444444444444444444444444444444444' as const;
const CONTRACT = '0x6666666666666666666666666666666666666666' as const;
const TX = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;

function created(noteId: bigint, donor: `0x${string}`, delegate: `0x${string}`, amount: bigint, logIndex = 0): DelegationEvent {
  const event: NoteCreatedEvent = {
    noteId, donor, delegate, amount, token: TOKEN, tokenType: 0, tokenId: 0n,
    contractAddress: CONTRACT, blockNumber: 1n, blockTimestamp: 10n, transactionHash: TX, logIndex,
  };
  return { type: 'noteCreated', event };
}

function delegated(noteId: bigint, delegate: `0x${string}`): DelegationEvent {
  const event: NoteDelegatedEvent = {
    noteId, delegate, contractAddress: CONTRACT, blockNumber: 2n, blockTimestamp: 20n, transactionHash: TX, logIndex: 1,
  };
  return { type: 'noteDelegated', event };
}

function split(fromNoteId: bigint, newNoteId: bigint, amount: bigint): DelegationEvent {
  const event: NoteSplitEvent = {
    fromNoteId, newNoteId, amount, contractAddress: CONTRACT, blockNumber: 2n, blockTimestamp: 20n, transactionHash: TX, logIndex: 0,
  };
  return { type: 'noteSplit', event };
}

describe('foldDelegationState', () => {
  it('records an undelegated deposit', () => {
    const { notes } = foldDelegationState([created(1n, ALICE, ZERO, 100n)]);
    const note = notes.get('1');
    assert.ok(note);
    assert.strictEqual(note.donor, ALICE);
    assert.strictEqual(note.delegate, ZERO);
    assert.strictEqual(note.owner, ALICE);
    assert.strictEqual(note.rootOwner, ALICE);
    assert.strictEqual(note.amount, '100');
  });

  it('delegates in place and replaces the delegate without a new id', () => {
    const { notes } = foldDelegationState([
      created(1n, ALICE, ZERO, 100n),
      delegated(1n, BOB),
      delegated(1n, CAROL),
    ]);
    const note = notes.get('1');
    assert.strictEqual(note?.delegate, CAROL);
    assert.strictEqual(note?.owner, CAROL);
    assert.strictEqual(note?.donor, ALICE);
  });

  it('splits cash and clears the delegate on revoke', () => {
    const events = [
      created(1n, ALICE, BOB, 100n),
      created(2n, ALICE, ZERO, 40n, 1),
      split(1n, 2n, 40n),
      { type: 'noteRevoked', event: {
        noteId: 1n, revoker: ALICE, contractAddress: CONTRACT, blockNumber: 3n, blockTimestamp: 30n, transactionHash: TX, logIndex: 0,
      } satisfies NoteRevokedEvent } as DelegationEvent,
    ];
    const { notes } = foldDelegationState(events);
    assert.strictEqual(notes.get('1')?.amount, '60');
    assert.strictEqual(notes.get('1')?.delegate, ZERO);
    assert.strictEqual(notes.get('2')?.parentNoteId, '1');
    assert.strictEqual(notes.get('2')?.amount, '40');
    const folded = foldNote('2', events);
    assert.strictEqual(folded?.chain.length, 1);
    assert.strictEqual(folded?.chain[0].address, ALICE);
  });
});
