import type { Note, NoteIntentAttestation, DelegationChainLink } from './types.js';
import type {
  NoteCreatedEvent,
  NoteDelegatedEvent,
  NoteSplitEvent,
  NoteRevokedEvent,
  FundsReclaimedEvent,
  NoteConsumedEvent,
  ERC1155PurchasedEvent,
  RefundedIntoNoteEvent,
  ReimbursementClaimedIntoNoteEvent,
  NoteIntentAttestedEvent,
} from './events.js';

const ZERO = '0x0000000000000000000000000000000000000000';

export type DelegationEvent =
  | { type: 'noteCreated'; event: NoteCreatedEvent }
  | { type: 'noteDelegated'; event: NoteDelegatedEvent }
  | { type: 'noteSplit'; event: NoteSplitEvent }
  | { type: 'noteRevoked'; event: NoteRevokedEvent }
  | { type: 'fundsReclaimed'; event: FundsReclaimedEvent }
  | { type: 'noteConsumed'; event: NoteConsumedEvent }
  | { type: 'erc1155Purchased'; event: ERC1155PurchasedEvent }
  | { type: 'refundedIntoNote'; event: RefundedIntoNoteEvent }
  | { type: 'reimbursementClaimedIntoNote'; event: ReimbursementClaimedIntoNoteEvent };

export interface NoteState {
  id: string;
  contractAddress: `0x${string}`;
  amount: bigint;
  token: `0x${string}`;
  tokenType: number;
  tokenId: bigint;
  active: boolean;
  parentNoteId?: string;
  createdAt: string;
  createdAtBlock: string;
  createdAtLogIndex: number;
  updatedAt: string;
  donor: `0x${string}`;
  delegate: `0x${string}`;
}

function contractScopedId(contractAddress: `0x${string}`, id: bigint | string): string {
  return `${contractAddress.toLowerCase()}:${id.toString()}`;
}

function lookupByScopedOrBareId<T>(map: Map<string, T>, noteId: string): T | undefined {
  const direct = map.get(noteId);
  if (direct) return direct;

  let match: T | undefined;
  for (const [key, value] of map) {
    if (key.endsWith(`:${noteId}`)) {
      if (match) return undefined;
      match = value;
    }
  }
  return match;
}

function isZero(address: string): boolean {
  return address.toLowerCase() === ZERO;
}

function chainOf(state: NoteState): DelegationChainLink[] {
  const chain: DelegationChainLink[] = [{
    address: state.donor,
    position: 0,
    createdAt: state.createdAt,
  }];
  if (!isZero(state.delegate)) {
    chain.push({ address: state.delegate, position: 1, createdAt: state.updatedAt });
  }
  return chain;
}

function toNote(state: NoteState): Note {
  const owner = isZero(state.delegate) ? state.donor : state.delegate;
  return {
    id: state.id,
    contractAddress: state.contractAddress,
    amount: state.amount.toString(),
    token: state.token,
    tokenType: state.tokenType,
    tokenId: state.tokenId.toString(),
    donor: state.donor,
    delegate: state.delegate,
    owner,
    rootOwner: state.donor,
    active: state.active,
    parentNoteId: state.parentNoteId,
    createdAt: state.createdAt,
    createdAtBlock: state.createdAtBlock,
    createdAtLogIndex: state.createdAtLogIndex,
    updatedAt: state.updatedAt,
  };
}

function touchParent(stateMap: Map<string, NoteState>, contractAddress: `0x${string}`, from: bigint, child: bigint): void {
  const childState = stateMap.get(contractScopedId(contractAddress, child));
  if (childState && !childState.parentNoteId) childState.parentNoteId = from.toString();
}

/**
 * Fold note events into donor/delegate state.
 *
 * NoteCreated is the birth of every note, including splits, receipts, refunds,
 * and reimbursements. NoteSplit only reduces the parent and records the parent id.
 * NoteDelegated sets or replaces the delegate in place. NoteRevoked clears it.
 */
export function foldDelegationState(
  events: DelegationEvent[],
  initialStateMap?: Map<string, NoteState>,
): {
  notes: Map<string, Note>;
  chains: Map<string, DelegationChainLink[]>;
  stateMap: Map<string, NoteState>;
} {
  const stateMap = new Map<string, NoteState>(
    initialStateMap
      ? [...initialStateMap.entries()].map(([id, s]) => [id, { ...s }])
      : [],
  );

  for (const ev of events) {
    switch (ev.type) {
      case 'noteCreated': {
        const { noteId, donor, delegate, amount, token, tokenType, tokenId, blockTimestamp, blockNumber, logIndex } =
          ev.event;
        stateMap.set(contractScopedId(ev.event.contractAddress, noteId), {
          id: noteId.toString(),
          contractAddress: ev.event.contractAddress,
          amount,
          token,
          tokenType,
          tokenId,
          active: true,
          createdAt: blockTimestamp.toString(),
          createdAtBlock: blockNumber.toString(),
          createdAtLogIndex: logIndex,
          updatedAt: blockTimestamp.toString(),
          donor,
          delegate,
        });
        break;
      }
      case 'noteSplit': {
        const { fromNoteId, newNoteId, amount, blockTimestamp } = ev.event;
        const original = stateMap.get(contractScopedId(ev.event.contractAddress, fromNoteId));
        if (original) {
          original.amount = original.amount > amount ? original.amount - amount : 0n;
          original.updatedAt = blockTimestamp.toString();
        }
        touchParent(stateMap, ev.event.contractAddress, fromNoteId, newNoteId);
        break;
      }
      case 'noteDelegated': {
        const note = stateMap.get(contractScopedId(ev.event.contractAddress, ev.event.noteId));
        if (note) {
          note.delegate = ev.event.delegate;
          note.updatedAt = ev.event.blockTimestamp.toString();
        }
        break;
      }
      case 'noteRevoked': {
        const note = stateMap.get(contractScopedId(ev.event.contractAddress, ev.event.noteId));
        if (note) {
          note.delegate = ZERO;
          note.updatedAt = ev.event.blockTimestamp.toString();
        }
        break;
      }
      case 'fundsReclaimed': {
        const note = stateMap.get(contractScopedId(ev.event.contractAddress, ev.event.noteId));
        if (note) {
          note.active = false;
          note.amount = 0n;
          note.updatedAt = ev.event.blockTimestamp.toString();
        }
        break;
      }
      case 'erc1155Purchased':
        break;
      case 'noteConsumed': {
        const { noteId, remainingAmount, deleted, blockTimestamp } = ev.event;
        const note = stateMap.get(contractScopedId(ev.event.contractAddress, noteId));
        if (note) {
          note.amount = remainingAmount;
          if (deleted) note.active = false;
          note.updatedAt = blockTimestamp.toString();
        }
        break;
      }
      case 'refundedIntoNote':
        touchParent(stateMap, ev.event.contractAddress, ev.event.inputNoteId, ev.event.outputNoteId);
        break;
      case 'reimbursementClaimedIntoNote':
        touchParent(
          stateMap,
          ev.event.contractAddress,
          ev.event.receiptNoteId,
          ev.event.reimbursementNoteId,
        );
        break;
    }
  }

  const notes = new Map<string, Note>();
  const chains = new Map<string, DelegationChainLink[]>();
  const bareIdCounts = new Map<string, number>();
  for (const state of stateMap.values()) {
    bareIdCounts.set(state.id, (bareIdCounts.get(state.id) ?? 0) + 1);
  }
  for (const [scopedId, state] of stateMap) {
    const note = toNote(state);
    const chain = chainOf(state);
    notes.set(scopedId, note);
    chains.set(scopedId, chain);
    if (bareIdCounts.get(state.id) === 1) {
      notes.set(state.id, note);
      chains.set(state.id, chain.map((link) => ({ ...link })));
    }
  }
  return { notes, chains, stateMap };
}

export function uniqueNotes(notes: Iterable<Note>): Note[] {
  return [...new Set(notes)];
}

export function foldNote(
  noteId: string,
  events: DelegationEvent[],
  initialStateMap?: Map<string, NoteState>,
): {
  note: Note;
  chain: DelegationChainLink[];
  stateMap: Map<string, NoteState>;
} | null {
  const { notes, chains, stateMap } = foldDelegationState(events, initialStateMap);
  const note = lookupByScopedOrBareId(notes, noteId);
  const chain = lookupByScopedOrBareId(chains, noteId);
  if (!note || !chain) return null;
  return { note, chain, stateMap };
}

export function foldNoteIntentAttestations(
  events: NoteIntentAttestedEvent[],
): NoteIntentAttestation[] {
  const map = new Map<string, NoteIntentAttestation>();
  for (const event of events) {
    const key = `${event.attester.toLowerCase()}:${event.noteContract.toLowerCase()}:${event.noteId.toString()}`;
    map.set(key, {
      attester: event.attester,
      noteContract: event.noteContract,
      noteId: event.noteId.toString(),
      intendedStatementId: event.intendedStatementId,
      createdAt: event.blockTimestamp.toString(),
      blockNumber: event.blockNumber.toString(),
      logIndex: event.logIndex,
    });
  }
  return [...map.values()];
}
