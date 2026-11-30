/**
 * Tiny-seed project requests.
 *
 * These are fundable-work requests (desired outcome before a provider exists),
 * not skill requests. See specs/product/fundable-work-requests.md.
 */

import { fileURLToPath } from 'url';
import { MutableRefUpdaterAbi, PublishedDataAbi } from '@commonality/sdk/abis';
import { publishProjectRequest } from '@commonality/sdk/project-requests';
import type { RequestBody } from '@commonality/sdk/project-requests';
import type { IpfsCidV1, WriteClients } from '@commonality/sdk/utils';
import { FUNDED_HARDHAT_DEV_KEYS } from './seedCauseRoster.js';
import { CONTRACT_ADDRESSES, loadEnv, RPC_URL } from './loadEnv.js';
import { createSeedClients } from './seedRpc.js';
import { tinyStatementCidMap } from './seedWorkSkills.js';

loadEnv();

export interface TinyProjectRequest {
  accountIndex: number;
  slug: string;
  outcome: string;
  requirements: string[];
  /** Plank ids. At least one must resolve so a followed board can count the request. */
  statementIds: string[];
}

export const TINY_PROJECT_REQUESTS: readonly TinyProjectRequest[] = [
  {
    accountIndex: 0,
    slug: 'park-slide',
    outcome: 'A slide in the public park that children can use without a fee.',
    requirements: ['Public access', 'A maintenance plan', 'No party branding'],
    statementIds: ['scripture/natural-christian'],
  },
  {
    accountIndex: 9,
    slug: 'clinic-pamphlet',
    outcome: 'A short pamphlet a clinic can hand out that explains the alternatives named in this statement.',
    requirements: ['Plain language', 'Sources listed', 'No fundraising ask inside the pamphlet'],
    statementIds: ['abortion/natural-secular'],
  },
  {
    accountIndex: 4,
    slug: 'mutual-aid-ledger',
    outcome: 'A public ledger a small mutual-aid pot can point donors at.',
    requirements: ['Updated at least monthly', 'Shows inflows and outflows', 'No private addresses of recipients'],
    statementIds: ['markets/natural-christian'],
  },
];

export function requestBodyForTinyProjectRequest(
  request: TinyProjectRequest,
  cids: Map<string, IpfsCidV1>,
): RequestBody {
  const statementCids = request.statementIds.map((id) => {
    const cid = cids.get(id);
    if (!cid) throw new Error(`Missing statement cid for ${id}`);
    return cid;
  });
  return {
    slug: request.slug,
    outcome: request.outcome,
    requirements: request.requirements,
    participationLimits: ['Funding this does not endorse the provider’s other politics.'],
    statementCids,
    contextNote: '',
    responseDeadline: null,
    previousCid: null,
  };
}

export async function publishTinyProjectRequests(
  cids: Map<string, IpfsCidV1> = tinyStatementCidMap(),
): Promise<number> {
  const publishedData = CONTRACT_ADDRESSES.publishedData as `0x${string}` | undefined;
  const mutableRefUpdater = CONTRACT_ADDRESSES.mutableRefUpdater as `0x${string}` | undefined;
  if (!publishedData || !mutableRefUpdater) {
    console.warn('PublishedData or MutableRefUpdater missing — skipping project requests.');
    return 0;
  }
  const contracts = {
    publishedData: { address: publishedData, abi: PublishedDataAbi },
    mutableRefUpdater: { address: mutableRefUpdater, abi: MutableRefUpdaterAbi },
  };
  let published = 0;
  console.log('\n=== Publishing tiny project requests ===\n');
  for (const request of TINY_PROJECT_REQUESTS) {
    const key = FUNDED_HARDHAT_DEV_KEYS[request.accountIndex];
    if (!key || !request.statementIds.every((id) => cids.has(id))) {
      console.warn(`  Skipping HH#${request.accountIndex} ${request.slug}: missing key or statement`);
      continue;
    }
    const clients = createSeedClients(key, RPC_URL);
    try {
      await publishProjectRequest(
        clients as WriteClients,
        contracts,
        requestBodyForTinyProjectRequest(request, cids),
      );
      published += 1;
      console.log(`  ✓ HH#${request.accountIndex} project request ${request.slug}`);
    } catch (error) {
      console.warn(
        `  Failed HH#${request.accountIndex} ${request.slug}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return published;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  publishTinyProjectRequests()
    .then((count) => {
      console.log(`Published ${count} project requests.`);
      process.exit(0);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
