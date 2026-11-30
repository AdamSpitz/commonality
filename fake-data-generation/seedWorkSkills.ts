/**
 * Tiny-seed work-pledges and work-requests.
 *
 * These are volunteer-discovery documents (a skill toward one statement), not
 * money pledges and not requests-for-work. See specs/product/volunteer-discovery.md.
 * Authors are Hardhat personas who already sign the statement they name.
 */

import { fileURLToPath } from 'url';
import { PublishedDataAbi } from '@commonality/sdk/abis';
import {
  createStatement,
  publishDocumentToPublishedData,
  publishedDataCidForDocument,
} from '@commonality/sdk/displayable-documents';
import {
  buildWorkPledgeDocument,
  buildWorkSkillRequestDocument,
  type VolunteerDiscoveryBody,
} from '@commonality/sdk/volunteer-discovery';
import type { DisplayableDocument } from '@commonality/sdk/displayable-documents';
import { type IpfsCidV1, type WriteClients } from '@commonality/sdk/utils';
import { FUNDED_HARDHAT_DEV_KEYS } from './seedCauseRoster.js';
import { CONTRACT_ADDRESSES, loadEnv, RPC_URL } from './loadEnv.js';
import { createSeedClients } from './seedRpc.js';
import {
  loadSeedCollectionFile,
  loadTinyClusterDefs,
  plankFromCollection,
  type SeedPlank,
} from './seedTinyCluster.js';

loadEnv();

export interface TinyWorkSkillPost {
  accountIndex: number;
  kind: 'pledge' | 'request';
  /** Plank id, e.g. scripture/natural-christian. Must be a natural the persona signs. */
  statementId: string;
  skills: string[];
  note: string;
}

/**
 * Hand-authored so a followed board has both sides, including a match
 * (grant writing on the secular abortion plank) and a post from Hardhat #0.
 */
export const TINY_WORK_SKILL_POSTS: readonly TinyWorkSkillPost[] = [
  {
    accountIndex: 0,
    kind: 'pledge',
    statementId: 'scripture/natural-christian',
    skills: ['grant writing'],
    note: 'I can draft a one-page ask for a congregation that wants a translation draft but has never written a grant.',
  },
  {
    accountIndex: 1,
    kind: 'pledge',
    statementId: 'scripture/natural-christian',
    skills: ['translation'],
    note: 'I can review a first-pass translation of a short passage and mark where the English is unclear.',
  },
  {
    accountIndex: 2,
    kind: 'request',
    statementId: 'scripture/natural-christian',
    skills: ['graphic design'],
    note: 'Need someone who can lay out a printable sample page so a church can see the draft before they pledge.',
  },
  {
    accountIndex: 4,
    kind: 'pledge',
    statementId: 'markets/natural-christian',
    skills: ['bookkeeping'],
    note: 'I can keep a simple public ledger for a small mutual-aid pot so donors can see where the money went.',
  },
  {
    accountIndex: 9,
    kind: 'request',
    statementId: 'abortion/natural-secular',
    skills: ['grant writing'],
    note: 'Looking for someone who will write the funding ask for a clinic-alternatives pamphlet, not run the project.',
  },
  {
    accountIndex: 5,
    kind: 'pledge',
    statementId: 'abortion/natural-secular',
    skills: ['grant writing'],
    note: 'I have written small foundation asks before and will do one for this statement if someone else owns the project.',
  },
  {
    accountIndex: 6,
    kind: 'pledge',
    statementId: 'colorblind-merit/natural-secular',
    skills: ['legal research'],
    note: 'I can pull the public cases a short brief would need. I am not offering to file anything.',
  },
  {
    accountIndex: 3,
    kind: 'request',
    statementId: 'lgbt/natural-secular',
    skills: ['web design'],
    note: 'Need a plain page that states the adult-liberty line without the youth-medicine fight mixed in.',
  },
  {
    accountIndex: 0,
    kind: 'request',
    statementId: 'markets/natural-christian',
    skills: ['bookkeeping'],
    note: 'If someone will keep the ledger, I can point a couple of congregations at it. I will not do the books myself.',
  },
];

/** Same document shape publishGeneratedStatement uses for a tiny-cluster plank. */
export function statementCidForPlank(domain: string, plank: SeedPlank): IpfsCidV1 {
  const document = createStatement({
    content: plank.text,
    topic: domain,
    extras: {
      domain,
      position: plank.id,
      statementType: 'simple',
      references: [],
    },
  });
  return publishedDataCidForDocument(document) as IpfsCidV1;
}

/** Plank id → published-data CID, using the domain the tiny publisher assigns. */
export function tinyStatementCidMap(): Map<string, IpfsCidV1> {
  const cids = new Map<string, IpfsCidV1>();
  for (const cluster of loadTinyClusterDefs()) {
    const collection = loadSeedCollectionFile(cluster.collectionId);
    for (const parent of cluster.parents) {
      for (const ref of parent.naturals) {
        const plank = plankFromCollection(collection, ref);
        cids.set(plank.id, statementCidForPlank(parent.slug, plank));
      }
    }
    const mediatorRefs = [
      ...cluster.parents.flatMap((parent) => parent.modifieds),
      ...cluster.bridge.planks,
    ];
    for (const ref of mediatorRefs) {
      if (cids.has(ref)) continue;
      const plank = plankFromCollection(collection, ref);
      cids.set(plank.id, statementCidForPlank(cluster.collectionId, plank));
    }
  }
  return cids;
}

export function documentForWorkSkillPost(
  post: TinyWorkSkillPost,
  statementCid: string,
): DisplayableDocument {
  const input: VolunteerDiscoveryBody = {
    statementCid,
    skills: post.skills,
    note: post.note,
  };
  return post.kind === 'pledge'
    ? buildWorkPledgeDocument(input)
    : buildWorkSkillRequestDocument(input);
}

export async function publishTinyWorkSkills(
  cids: Map<string, IpfsCidV1> = tinyStatementCidMap(),
): Promise<number> {
  const publishedData = CONTRACT_ADDRESSES.publishedData as `0x${string}` | undefined;
  if (!publishedData) {
    console.warn('PublishedData missing — skipping work-pledges and work-requests.');
    return 0;
  }
  const contract = { address: publishedData, abi: PublishedDataAbi };
  let published = 0;
  console.log('\n=== Publishing tiny work-pledges and work-requests ===\n');
  for (const post of TINY_WORK_SKILL_POSTS) {
    const key = FUNDED_HARDHAT_DEV_KEYS[post.accountIndex];
    const statementCid = cids.get(post.statementId);
    if (!key || !statementCid) {
      console.warn(`  Skipping HH#${post.accountIndex} ${post.kind}: missing key or ${post.statementId}`);
      continue;
    }
    const clients = createSeedClients(key, RPC_URL);
    try {
      await publishDocumentToPublishedData(
        clients as WriteClients,
        contract,
        documentForWorkSkillPost(post, statementCid),
      );
      published += 1;
      console.log(`  ✓ HH#${post.accountIndex} ${post.kind} ${post.skills.join(', ')} on ${post.statementId}`);
    } catch (error) {
      console.warn(
        `  Failed HH#${post.accountIndex} ${post.kind} on ${post.statementId}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return published;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  publishTinyWorkSkills()
    .then((count) => {
      console.log(`Published ${count} work-skill documents.`);
      process.exit(0);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
