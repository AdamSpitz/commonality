
import type { Currency } from '../../utils/currency.js';

/**
 * A delegatable note. The donor deposited the funds. `delegate` is zero when
 * the donor still directs the note; otherwise the delegate does.
 */
export interface Note {
  /** Unique numeric ID assigned by the DelegatableNotes contract. */
  id: string;
  /** Address of the DelegatableNotes contract version that assigned this ID. */
  contractAddress: string;
  /** Current value of the note (in wei for ETH). */
  amount: string;
  /** Token contract address (zero address for native ETH). */
  token: string;
  /** Token type: 0 = ERC-20 (or native ETH), 1 = ERC-1155. */
  tokenType: number;
  /** Token ID (only meaningful for ERC-1155 notes). */
  tokenId: string;
  /** Address that deposited the funds. */
  donor: string;
  /** Address directing the note, or the zero address when undelegated. */
  delegate: string;
  /** Who may spend the note: the delegate if set, otherwise the donor. */
  owner: string;
  /** Alias of `donor`, kept for callers that still say root owner. */
  rootOwner: string;
  /** Whether the note is still active (not consumed, reclaimed, or revoked). */
  active: boolean;
  /** If this note was created by splitting another note, the parent's ID. */
  parentNoteId?: string;
  /** Block timestamp when the note was created. */
  createdAt: string;
  /** Block number when the note was created. */
  createdAtBlock: string;
  /** Log index of the note's NoteCreated event. */
  createdAtLogIndex?: number;
  /** Block timestamp of the most recent event affecting this note. */
  updatedAt: string;
}

/**
 * An attestation declaring the intended purpose (cause/statement) of a note.
 *
 * Recorded via the NoteIntent contract so that the delegation chain's
 * purpose is visible on-chain before spending.
 */
export interface NoteIntentAttestation {
  /** Address of the attester. */
  attester: string;
  /** Address of the DelegatableNotes contract holding the note. */
  noteContract: string;
  /** Numeric ID of the note. */
  noteId: string;
  /** CIDv1 of the statement/cause, or null when the root cleared intent. */
  intendedStatementId: string | null;
  /** Block timestamp of the attestation. */
  createdAt: string;
  /** Block number of the attestation. */
  blockNumber: string;
  /** Log index within the attestation block. */
  logIndex: number;
}

export interface NoteIntentAggregateCurrency {
  chainId: number;
  tokenAddress: string;
  amount: string;
  contributorCount: number;
}

export interface NoteIntentAggregate {
  statementId: string;
  currencies: NoteIntentAggregateCurrency[];
  contributorCount: number;
  noteCount: number;
}

/**
 * One hop of a note: position 0 is the donor, position 1 is the delegate when set.
 */
export interface DelegationChainLink {
  /** Ethereum address at this position in the chain. */
  address: string;
  /** Position in the chain (0 = root, higher = closer to leaf). */
  position: number;
  /** Block timestamp when this link was added. */
  createdAt: string;
}

/** DelegationChainLink with noteId included — returned by batch chain queries */
export interface DelegationChainLinkWithNote extends DelegationChainLink {
  noteId: string;
  /** Address of the DelegatableNotes contract version that assigned noteId. */
  noteContract: string;
}

export interface StandingPledge {
  id: string;
  /** Address of the RecurringPledges contract version that assigned this ID. */
  contractAddress: string;
  rootOwner: string;
  delegateTo: string;
  token: string;
  amountPerPeriod: string;
  period: string;
  causeRef: string;
  backingType: number;
  lastExecuted: string;
  active: boolean;
  createdAt: string;
  createdAtBlock: string;
  updatedAt: string;
  executedNoteIds: string[];
}

/** A "purchased" note event — records a note being spent on a primary market purchase */
export interface NoteEvent {
  noteId: string;
  /** Address of the DelegatableNotes contract version that assigned noteId. */
  noteContract: string;
  transactionHash: string;
  data: string | null; // JSON with { inputNoteIds, outputNoteIds, erc1155Contract, ... }
}

export type DonationActivityStatus = 'receipt active' | 'refunded' | 'reimbursed';

/** One project allocation made from notes rooted in a donor's wallet. */
export interface DonationActivity {
  id: string;
  noteContract: string;
  transactionHash: string;
  createdAt: string;
  blockNumber: string;
  directedBy: string;
  amount: string;
  currency: Currency;
  projectAddress: string | null;
  projectMetadataCid?: string;
  receiptContract: string;
  receiptNoteIds: string[];
  inputNoteIds: string[];
  intendedStatementIds: string[];
  standingPledgeIds: string[];
  status: DonationActivityStatus;
  reimbursedAmount: string;
}
