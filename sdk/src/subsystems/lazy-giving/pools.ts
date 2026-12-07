import type { Abi } from 'viem';
import { AssuranceContractAbi } from '../../abis.js';
import { decodeRawEventArgs } from '../../utils/decodeRawEvent.js';
import type { RawEventFromCache } from '../../utils/eventCacheClient.js';
import type { Currency } from '../../utils/currency.js';
import type { ContributorReimbursementState, ProjectReimbursementState } from './types.js';

export const poolEventNames = [
  'PoolScoutPurchased', 'PoolNormalDonation', 'PoolPurchased', 'PoolForgone',
  'PoolWithdrawal', 'PoolClaimed', 'PoolReleased',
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

/** Fold frozen-share reimbursement. Shares change only before the first repayment. */
export function foldReimbursementPools(projectAddress: string, events: PoolEvent[], currency: Currency,
  chainTimestamp: bigint, claimWindow: bigint): { project: ProjectReimbursementState; contributors: ContributorReimbursementState[] } {
  let totalShares = 0n, totalReimbursed = 0n, pot = 0n;
  let early = 0n, withdrawn = 0n, forgone = 0n, succeededAt = 0n;
  let state: 'open' | 'claimed' | 'released' | 'failed' = 'open';
  type Holder = { shares: bigint; redeemed: bigint; donated: bigint; reimburser: bigint;
    early: bigint; withdrawn: bigint; forgone: bigint };
  const holders = new Map<string, Holder>();
  const holder = (address: unknown) => {
    const key = String(address).toLowerCase();
    if (!holders.has(key)) holders.set(key, { shares: 0n, redeemed: 0n, donated: 0n, reimburser: 0n,
      early: 0n, withdrawn: 0n, forgone: 0n });
    return holders.get(key)!;
  };
  const earned = (shares: bigint) => totalShares === 0n ? 0n : shares * totalReimbursed / totalShares;
  const unreimbursed = (shares: bigint) => totalShares === 0n ? 0n : shares * (totalShares - totalReimbursed) / totalShares;
  for (const e of [...events].sort((a, b) => a.blockNumber < b.blockNumber ? -1 : a.blockNumber > b.blockNumber ? 1 : a.logIndex - b.logIndex)) {
    const a = e.args;
    const n = (key: string) => BigInt(a[key] as bigint);
    switch (e.name) {
      case 'SuccessNoted': succeededAt = n('succeededAt'); break;
      case 'PoolScoutPurchased': {
        const h = holder(a.holder); const amount = n('amount');
        h.shares = n('shares'); h.early += amount;
        totalShares += amount; pot += amount; early += amount; break;
      }
      case 'PoolNormalDonation': holder(a.holder).donated += n('amount'); pot += n('amount'); break;
      case 'PoolPurchased': holder(a.buyer).reimburser += n('amount'); totalReimbursed = n('totalReimbursed'); break;
      case 'PoolForgone': {
        const h = holder(a.holder); const amount = n('amount');
        h.shares = n('shares'); h.donated += amount; h.forgone += amount;
        totalShares -= amount; forgone += amount; break;
      }
      case 'PoolWithdrawal': {
        const h = holder(a.holder); h.withdrawn += n('amount'); withdrawn += n('amount'); break;
      }
      case 'PoolClaimed': state = 'claimed'; pot = 0n; break;
      case 'PoolReleased': state = 'released'; break;
      case 'PoolFailureRecorded': state = 'failed'; break;
      case 'PoolReceiptRefund': {
        const h = holder(a.holder); const scout = n('scout'), donated = n('donated');
        h.shares -= scout; h.donated -= donated; h.early -= scout; totalShares -= scout;
        early -= scout; pot -= scout + donated; break;
      }
      case 'PoolRedeemed': {
        const h = holder(a.holder); const kind = n('kind');
        if (kind === 0n) h.redeemed += n('shares');
        else if (kind === 1n) h.reimburser -= n('shares');
        else h.donated -= n('shares');
        pot -= n('amount'); break;
      }
    }
  }
  const effective = state === 'open' && succeededAt > 0n && chainTimestamp >= succeededAt + claimWindow ? 'released' : state;
  const closed = effective === 'released' || effective === 'failed';
  return {
    project: { projectAddress, currency, potState: effective, pot: pot.toString(),
      succeededAt: succeededAt.toString(), claimWindow: claimWindow.toString(), totalScoutShares: totalShares.toString(),
      totalEarlyContributions: early.toString(), totalRetroactiveDonations: totalReimbursed.toString(),
      outstandingReimbursement: closed ? '0' : (totalShares - totalReimbursed).toString(),
      totalReimbursementsWithdrawn: withdrawn.toString(), totalReimbursementsForgone: forgone.toString() },
    contributors: [...holders].map(([contributor, h]) => ({
      projectAddress, contributor, currency, earlyContribution: h.early.toString(),
      futureReimbursementClaim: closed ? '0' : unreimbursed(h.shares).toString(),
      reimbursableAmount: (earned(h.shares) - h.withdrawn).toString(), withdrawnAmount: h.withdrawn.toString(),
      forgoneAmount: h.forgone.toString(), scoutShares: h.shares.toString(),
      donatedBalance: h.donated.toString(), pool1Balance: h.reimburser.toString(),
      redeemableAmount: effective === 'released'
        ? (unreimbursed(h.shares - h.redeemed) + h.donated + h.reimburser).toString() : '0',
    })),
  };
}
