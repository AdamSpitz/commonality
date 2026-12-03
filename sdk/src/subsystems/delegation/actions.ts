/**
 * User actions for Delegation subsystem
 */

import { type Address, type Hash, type Abi, parseEventLogs, zeroHash } from 'viem';
import { type WriteClients } from '../../utils/ethereum.js';
import { DelegatableNotesAbi } from '../../abis.js';
import { approveERC20Spend } from '../../utils/erc20.js';

// ============================================================================
// Delegation Actions
// ============================================================================

export interface DelegatableNotesContract {
  address: Address;
  abi: Abi;
}

export interface PurchaseShare {
  noteId: bigint;
  chain: Address[];
  shares: bigint;
}

export const TokenType = {
  ERC20: 0,
  ERC1155: 1,
} as const;

async function extractCreatedNoteId(
  clients: WriteClients,
  hash: Hash,
): Promise<{ hash: Hash; noteId: bigint }> {
  const receipt = await clients.publicClient.waitForTransactionReceipt({ hash });

  const parsedLogs = parseEventLogs({
    abi: DelegatableNotesAbi,
    eventName: 'NoteCreated',
    logs: receipt.logs,
  });

  if (parsedLogs.length === 0) {
    throw new Error('Failed to find NoteCreated event in transaction logs');
  }

  return { hash, noteId: parsedLogs[0].args.noteId };
}

/**
 * Deposit ETH into a delegatable note
 *
 * Creates a new delegatable note funded with ETH. The note can later be delegated
 * to others or used to purchase from aligned projects.
 *
 * @param clients - Test wallet and public clients for interacting with the blockchain
 * @param delegatableNotesContract - The DelegatableNotes contract instance
 * @param params - Deposit parameters
 * @param params.amount - Amount of ETH to deposit (in wei)
 * @returns Transaction hash and the newly created noteId
 *
 * @example
 * ```typescript
 * const { noteId } = await depositETH(clients, contract, {
 *   amount: parseEther('1.0')
 * });
 * ```
 */
export async function depositETH(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    amount: bigint;
  }
): Promise<{ hash: Hash; noteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'deposit',
    args: [
      '0x0000000000000000000000000000000000000000', // address(0) for ETH
      TokenType.ERC20, // TokenType.ERC20 for ETH
      0n, // tokenId (unused for ETH)
      0n, // amount parameter (unused for ETH, use msg.value)
    ],
    value: params.amount,
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  return extractCreatedNoteId(clients, hash);
}

/**
 * Deposit ERC-20 payment tokens into a delegatable note.
 */
export async function depositERC20(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    token: Address;
    amount: bigint;
  }
): Promise<{ hash: Hash; noteId: bigint }> {
  await approveERC20Spend(clients, params.token, delegatableNotesContract.address, params.amount);

  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'deposit',
    args: [
      params.token,
      TokenType.ERC20,
      0n,
      params.amount,
    ],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  return extractCreatedNoteId(clients, hash);
}

/**
 * Delegate a note to another address
 *
 * Delegates all or part of a note's value to another address. If delegating a partial
 * amount, the note will be split into two: one for the delegate and one remainder note.
 *
 * @param clients - Test wallet and public clients for interacting with the blockchain
 * @param delegatableNotesContract - The DelegatableNotes contract instance
 * @param params - Delegation parameters
 * @param params.noteId - The ID of the note to delegate
 * @param params.owners - The delegation chain (leaf first, root last) that proves ownership
 * @param params.delegateTo - Address to delegate the note to
 * @param params.amount - Amount to delegate (can be partial or full note value)
 * @returns Transaction hash, the delegated note ID, and remainder note ID (0 if full delegation)
 *
 * @example
 * ```typescript
 * const { delegatedNoteId, remainderNoteId } = await delegateNote(clients, contract, {
 *   noteId: 1n,
 *   owners: [alice.address],
 *   delegateTo: bob.address,
 *   amount: parseEther('0.5')
 * });
 * ```
 */
async function readDelegationResult(
  clients: WriteClients,
  hash: Hash,
  noteId: bigint,
): Promise<{ hash: Hash; delegatedNoteId: bigint; remainderNoteId: bigint }> {
  const receipt = await clients.publicClient.waitForTransactionReceipt({ hash });
  let delegatedNoteId = noteId;
  let remainderNoteId = 0n;
  const chainSplitLogs = parseEventLogs({
    abi: DelegatableNotesAbi,
    eventName: 'ChainSplit',
    logs: receipt.logs,
  });
  if (chainSplitLogs.length > 0) {
    delegatedNoteId = chainSplitLogs[0].args.splitLeafId;
    remainderNoteId = chainSplitLogs[0].args.remainderLeafId;
  } else {
    const noteDelegatedLogs = parseEventLogs({
      abi: DelegatableNotesAbi,
      eventName: 'NoteDelegated',
      logs: receipt.logs,
    });
    if (noteDelegatedLogs.length > 0) {
      delegatedNoteId = noteDelegatedLogs[0].args.childNoteId;
    }
  }
  return { hash, delegatedNoteId, remainderNoteId };
}

export async function delegateWithDelay(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    owners: Address[];
    delegateTo: Address;
    amount: bigint;
    delay: bigint;
  },
): Promise<{ hash: Hash; delegatedNoteId: bigint; remainderNoteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'delegateWithDelay',
    args: [params.noteId, params.owners, params.delegateTo, params.amount, params.delay],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
  return readDelegationResult(clients, hash, params.noteId);
}

export async function delegateNote(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    owners: Address[]; // Delegation chain (leaf first, root last)
    delegateTo: Address;
    amount: bigint;
  }
): Promise<{ hash: Hash; delegatedNoteId: bigint; remainderNoteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'delegate',
    args: [params.noteId, params.owners, params.delegateTo, params.amount],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
  return readDelegationResult(clients, hash, params.noteId);
}

/**
 * Root replaces the current delegate. The new delegate receives a new note.
 * A full replacement retires `noteId`. A partial replacement leaves the
 * remainder on `noteId`, still delegated to the previous leaf.
 */
export async function replaceDelegate(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    owners: Address[];
    newDelegate: Address;
    amount: bigint;
  }
): Promise<{ hash: Hash; replacedNoteId: bigint; remainderNoteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'replaceDelegate',
    args: [params.noteId, params.owners, params.newDelegate, params.amount],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  const receipt = await clients.publicClient.waitForTransactionReceipt({ hash });
  const replacedLogs = parseEventLogs({
    abi: DelegatableNotesAbi,
    eventName: 'NoteDelegateReplaced',
    logs: receipt.logs,
  });
  const replaced = replacedLogs[0];
  const replacedNoteId = replaced?.args.toNoteId ?? params.noteId;
  // The event amount is the amount moved, which always equals params.amount.
  // A partial replacement leaves the old note in place.
  const chainHash = await clients.publicClient.readContract({
    address: delegatableNotesContract.address,
    abi: [{
      type: 'function',
      name: 'notes',
      stateMutability: 'view',
      inputs: [{ name: 'noteId', type: 'uint256' }],
      outputs: [{ name: 'chainHash', type: 'bytes32' }],
    }],
    functionName: 'notes',
    args: [params.noteId],
  } as never) as `0x${string}`;
  const retired = chainHash === zeroHash;
  return { hash, replacedNoteId, remainderNoteId: retired ? 0n : params.noteId };
}

/**
 * The donor takes part of a delegated note back. The original note stays
 * delegated. `amount` is greater than zero and less than the balance.
 * Reverts while a spend is pending.
 */
export async function partialTakeback(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    owners: Address[];
    amount: bigint;
  }
): Promise<{ hash: Hash; sliceNoteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'partialTakeback',
    args: [params.noteId, params.owners, params.amount],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  const receipt = await clients.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status === 'reverted') {
    throw new Error(`Partial takeback transaction reverted: ${hash}`);
  }
  const logs = parseEventLogs({
    abi: DelegatableNotesAbi,
    eventName: 'NotePartiallyTakenBack',
    logs: receipt.logs,
  });
  const takenBack = logs.find(log =>
    log.address.toLowerCase() === delegatableNotesContract.address.toLowerCase()
    && log.args.noteId === params.noteId
    && log.args.amount === params.amount,
  );
  if (!takenBack) {
    throw new Error(`Failed to find matching NotePartiallyTakenBack event in transaction logs: ${hash}`);
  }
  return { hash, sliceNoteId: takenBack.args.sliceNoteId };
}

/**
 * Revoke a delegated note back to a position in the chain.
 * The donor's full takeback, and the delegate handing the note back, are both this call.
 */
export async function revokeNote(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    owners: Address[]; // Current delegation chain (leaf first, root last)
  }
): Promise<Hash> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'revoke',
    args: [params.noteId, params.owners],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/** Revoke each note. A note that is already gone is skipped. */
export async function revokeMany(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    notes: { noteId: bigint; owners: Address[] }[];
  }
): Promise<Hash> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'revokeMany',
    args: [params.notes.map((note) => note.noteId), params.notes.map((note) => note.owners)],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/**
 * Reclaim funds from a root note (non-delegated)
 *
 * Withdraws the funds from a note that hasn't been delegated. Only the original
 * depositor can reclaim funds from their root notes.
 *
 * @param clients - Test wallet and public clients for interacting with the blockchain
 * @param delegatableNotesContract - The DelegatableNotes contract instance
 * @param noteId - The ID of the note to reclaim funds from
 * @returns Transaction hash
 *
 * @example
 * ```typescript
 * await reclaimFunds(clients, contract, noteId);
 * ```
 */
export async function reclaimFunds(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  noteId: bigint
): Promise<Hash> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'reclaimFunds',
    args: [noteId],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/**
 * Purchase from primary market using delegatable notes
 *
 * Uses one or more delegatable notes to purchase tokens from a project's primary market
 * (assurance contract). The notes are consumed as payment and the delegation chain members
 * receive credit for the purchase.
 *
 * @param clients - Test wallet and public clients for interacting with the blockchain
 * @param delegatableNotesContract - The DelegatableNotes contract instance
 * @param params - Purchase parameters
 * @param params.purchaseShares - Per-note purchased-token shares; shares sum to count
 * @param params.primaryMarket - Address of the assurance contract
 * @param params.erc1155Contract - Address of the project's token contract
 * @param params.tokenId - Token ID to purchase
 * @param params.count - Quantity to purchase
 * @returns Transaction hash
 *
 * @example
 * ```typescript
 * await purchaseFromPrimaryMarketWithNotes(clients, contract, {
 *   purchaseShares: [
 *     { noteId: 1n, chain: [alice.address], shares: 5n },
 *     { noteId: 2n, chain: [bob.address, alice.address], shares: 5n },
 *   ],
 *   primaryMarket: assuranceContract.address,
 *   erc1155Contract: tokenContract.address,
 *   tokenId: 0n,
 *   count: 10n
 * });
 * ```
 */
export async function purchaseFromPrimaryMarketWithNotes(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    purchaseShares: PurchaseShare[];
    primaryMarket: Address;
    erc1155Contract: Address;
    tokenId: bigint;
    count: bigint;
  }
): Promise<Hash> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'purchaseFromPrimaryMarket',
    args: [
      params.purchaseShares,
      params.primaryMarket,
      params.erc1155Contract,
      params.tokenId,
      params.count,
    ],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/**
 * Refund a receipt note from a failed assurance contract back into a note.
 *
 * The mirror image of {@link purchaseFromPrimaryMarketWithNotes}: where a purchase turns a
 * payment note into an ERC-1155 receipt note, a refund turns that receipt note back into a
 * settlement-token (ERC-20) note — but only once the assurance contract has entered its failed
 * state. The new note inherits the receipt note's delegation chain, so revocability is
 * preserved: a failed pledge replenishes the same revocable pool it was funded from instead of
 * stranding funds at an EOA. The whole note is refunded.
 *
 * @param clients - Test wallet and public clients for interacting with the blockchain
 * @param delegatableNotesContract - The DelegatableNotes contract instance
 * @param params - Refund parameters
 * @param params.noteId - The receipt note to refund (must be an ERC-1155 note)
 * @param params.chain - The note's delegation chain (leaf first, root last); chain[0] is the caller
 * @param params.primaryMarket - Address of the (failed) assurance contract that sold the receipts
 * @returns Transaction hash and the newly created settlement-token noteId
 *
 * @example
 * ```typescript
 * const { noteId } = await refundNote(clients, contract, {
 *   noteId: 5n,
 *   chain: [bob.address, alice.address],
 *   primaryMarket: assuranceContract.address,
 * });
 * ```
 */
export async function refundNote(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    chain: Address[]; // Delegation chain (leaf first, root last)
    primaryMarket: Address;
  }
): Promise<{ hash: Hash; noteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'refundIntoNote',
    args: [params.noteId, params.chain, params.primaryMarket],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  return extractCreatedNoteId(clients, hash);
}

/** Withdraw a receipt note's available reimbursement into its delegation chain. */
export async function claimNoteReimbursement(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: {
    noteId: bigint;
    chain: Address[];
    primaryMarket: Address;
  }
): Promise<{ hash: Hash; noteId: bigint }> {
  const hash = await clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'claimReimbursementIntoNote',
    args: [params.noteId, params.chain, params.primaryMarket],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });

  return extractCreatedNoteId(clients, hash);
}

/** Recover remaining principal of a scout receipt note after successful pot release. */
export async function redeemPoolIntoNote(clients: WriteClients, contract: DelegatableNotesContract,
  params: { noteId: bigint; chain: Address[]; primaryMarket: Address }): Promise<{ hash: Hash; noteId: bigint }> {
  const hash = await clients.walletClient.writeContract({ address: contract.address, abi: contract.abi,
    functionName: 'redeemPoolIntoNote', args: [params.noteId, params.chain, params.primaryMarket],
    chain: clients.walletClient.chain, account: clients.walletClient.account! });
  return extractCreatedNoteId(clients, hash);
}

export async function setUnsuspiciousDelay(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[]; delay: bigint },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'setUnsuspiciousDelay',
    args: [params.noteId, params.owners, params.delay],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}

export async function setFineListed(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[]; beneficiaryId: `0x${string}`; allowed: boolean },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'setFineListed',
    args: [params.noteId, params.owners, params.beneficiaryId, params.allowed],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}

export async function setSpendDelay(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[]; delay: bigint },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'setSpendDelay',
    args: [params.noteId, params.owners, params.delay],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}

export async function setStrictMode(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[]; enabled: boolean },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'setStrictMode',
    args: [params.noteId, params.owners, params.enabled],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}

export async function setSpendFlagger(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[]; flagger: Address; allowed: boolean },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'setSpendFlagger',
    args: [params.noteId, params.owners, params.flagger, params.allowed],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}

export async function approveScheduledSpend(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[] },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'approveScheduledSpend',
    args: [params.noteId, params.owners],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}

export async function cancelScheduledSpend(
  clients: WriteClients,
  delegatableNotesContract: DelegatableNotesContract,
  params: { noteId: bigint; owners: Address[] },
): Promise<Hash> {
  return clients.walletClient.writeContract({
    address: delegatableNotesContract.address,
    abi: delegatableNotesContract.abi,
    functionName: 'cancelScheduledSpend',
    args: [params.noteId, params.owners],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
}
