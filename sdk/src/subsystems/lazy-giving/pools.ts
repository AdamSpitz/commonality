import type { Abi } from 'viem';
import { AssuranceContractAbi } from '../../abis.js';
import { decodeRawEventArgs } from '../../utils/decodeRawEvent.js';
import type { RawEventFromCache } from '../../utils/eventCacheClient.js';
import type { Currency } from '../../utils/currency.js';
import type { ContributorReimbursementState, ProjectReimbursementState } from './types.js';

export const POOL_SCALE = 10n ** 76n;
export const poolEventNames = [
  'PoolInitialized',
  'PoolScoutPurchased', 'PoolNormalDonation', 'PoolPurchased', 'PoolForgone',
  'PoolSettled', 'PoolWithdrawal', 'PoolClaimed', 'PoolReleased',
  'PoolFailureRecorded', 'PoolReceiptRefund', 'PoolRedeemed', 'SuccessNoted',
] as const;
export interface PoolEvent {
  name: string;
  args: Record<string, unknown>;
  blockNumber: bigint;
  logIndex: number;
}
export function decodePoolEvents(events: RawEventFromCache[]): PoolEvent[] {
  return events.flatMap(raw => {
    if (!(poolEventNames as readonly string[]).includes(raw.eventName)) return [];
    const args = decodeRawEventArgs(raw, AssuranceContractAbi as Abi);
    return args ? [{ name: raw.eventName, args, blockNumber: BigInt(raw.blockNumber), logIndex: Number(raw.logIndex) }] : [];
  });
}

/** Fold only the version-2 family. Receipt events describe recognition and are deliberately excluded. */
export function foldReimbursementPools(projectAddress: string, events: PoolEvent[], currency: Currency,
  chainTimestamp: bigint, claimWindow: bigint): { project: ProjectReimbursementState; contributors: ContributorReimbursementState[] } {
  let product = POOL_SCALE, supply = 0n, totalShares = 0n, pot = 0n;
  let early = 0n, bought = 0n, withdrawn = 0n, forgone = 0n, succeededAt = 0n;
  let state: 'open' | 'claimed' | 'released' | 'failed' = 'open';
  type Holder = { shares: bigint; checkpoint: bigint; remainder: bigint; cash: bigint; donated: bigint;
    pool1: bigint; early: bigint; withdrawn: bigint; forgone: bigint };
  const holders = new Map<string, Holder>();
  const holder = (address: unknown) => {
    const key = String(address).toLowerCase();
    if (!holders.has(key)) holders.set(key, { shares: 0n, checkpoint: POOL_SCALE, remainder: 0n, cash: 0n,
      donated: 0n, pool1: 0n, early: 0n, withdrawn: 0n, forgone: 0n });
    return holders.get(key)!;
  };
  for (const e of [...events].sort((a, b) => a.blockNumber < b.blockNumber ? -1 : a.blockNumber > b.blockNumber ? 1 : a.logIndex - b.logIndex)) {
    const a = e.args;
    const n = (key: string) => BigInt(a[key] as bigint);
    switch (e.name) {
      case 'SuccessNoted': succeededAt = n('succeededAt'); break;
      case 'PoolScoutPurchased': {
        const h = holder(a.holder); const amount = n('amount');
        h.shares = n('shares'); h.checkpoint = product; h.early += amount;
        supply += amount; totalShares += amount; pot += amount; early += amount; break;
      }
      case 'PoolNormalDonation': holder(a.holder).donated += n('amount'); pot += n('amount'); break;
      case 'PoolPurchased': holder(a.buyer).pool1 += n('amount'); supply -= n('amount'); bought += n('amount'); product = n('product'); break;
      case 'PoolForgone': {
        const h = holder(a.holder); h.shares = n('shares'); h.donated += n('amount'); h.forgone += n('amount');
        supply -= n('amount'); totalShares -= n('sharesBurned'); forgone += n('amount'); break;
      }
      case 'PoolSettled': {
        if (n('poolId') !== 0n) break;
        const h = holder(a.holder); h.cash += n('credit'); h.remainder = n('remainder'); h.checkpoint = product; break;
      }
      case 'PoolWithdrawal': {
        const h = holder(a.holder); h.cash -= n('amount'); h.withdrawn += n('amount'); withdrawn += n('amount'); break;
      }
      case 'PoolClaimed': state = 'claimed'; pot = 0n; break;
      case 'PoolReleased': state = 'released'; break;
      case 'PoolFailureRecorded': state = 'failed'; break;
      case 'PoolReceiptRefund': {
        const h = holder(a.holder); const scout = n('scout'), donated = n('donated');
        h.shares -= scout; h.donated -= donated; h.early -= scout; totalShares -= scout;
        supply -= scout; early -= scout; pot -= scout + donated; break;
      }
      case 'PoolRedeemed': {
        const h = holder(a.holder);
        if (n('kind') === 0n) { h.shares -= n('sharesBurned'); totalShares -= n('sharesBurned'); }
        else if (n('kind') === 1n) h.pool1 -= n('sharesBurned');
        else h.donated -= n('sharesBurned');
        pot -= n('amount'); break;
      }
    }
  }
  const effective = state === 'open' && succeededAt > 0n && chainTimestamp >= succeededAt + claimWindow ? 'released' : state;
  return {
    project: { projectAddress, currency, accountingVersion: 2, potState: effective, pot: pot.toString(),
      succeededAt: succeededAt.toString(), claimWindow: claimWindow.toString(), totalScoutShares: totalShares.toString(),
      totalEarlyContributions: early.toString(), totalRetroactiveDonations: bought.toString(),
      outstandingReimbursement: effective === 'released' || effective === 'failed' || totalShares === 0n || product === 0n ? '0' : supply.toString(),
      totalReimbursementsWithdrawn: withdrawn.toString(), totalReimbursementsForgone: forgone.toString() },
    contributors: [...holders].map(([contributor, h]) => {
      const numerator = h.remainder + h.shares * (h.checkpoint - product);
      return { projectAddress, contributor, currency, earlyContribution: h.early.toString(),
        futureReimbursementClaim: effective === 'released' || effective === 'failed' ? '0' : (h.shares * product / POOL_SCALE).toString(),
        reimbursableAmount: (h.cash + numerator / POOL_SCALE).toString(), withdrawnAmount: h.withdrawn.toString(),
        forgoneAmount: h.forgone.toString(), scoutShares: h.shares.toString(),
        donatedBalance: h.donated.toString(), pool1Balance: h.pool1.toString(),
        redeemableAmount: effective === 'released' ? (h.shares * product / POOL_SCALE + h.donated + h.pool1).toString() : '0' };
    }),
  };
}
