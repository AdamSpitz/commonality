/**
 * Queries for Funding Portals subsystem (AlignmentAttestations)
 *
 * All queries use event cache + folds + chain reads.
 */

import {
  fetchEvents,
  fetchEventsComplete,
  padAddressAsTopic,
  type EventQueryParams,
} from '../../utils/eventCacheClient.js';
import {
  decodeAssuranceContractInitializedEvent,
  decodeSuccessAttestationEvent,
  decodeSuccessRevokedEvent,
} from '../../utils/eventDecoder.js';
import {
  getAlignedProjects,
  getAlignedSubjects,
  getAlignmentAttestation,
  getAlignmentsByAttester,
  getProjectAlignment,
  getProjectStatements,
  getSubjectStatements,
  normalizeTrustedAddresses,
  type TrustedAddressInput,
} from '../alignment-attestations/queries.js';
import { foldAlignmentAttestations } from '../alignment-attestations/folds.js';
import { ContentRegistryAbi } from '../../abis.js';
import { projectAddressFromAttestationSubject } from '../work-items/ids.js';
import {
  getProject,
  getProjectContributions,
  getProjectRefunds,
  getProjectReimbursementSnapshot,
  getProjectReimbursementState,
} from '../lazy-giving/queries.js';
import { getNoteIntentAggregate } from '../delegation/queries.js';
import {
  type SuccessAttestation,
  type IndirectSubjectAlignment,
  type IndirectSubjectSuccess,
  type CauseFundingMetrics,
  type ContributorStats,
  type SuccessfulProjectForCause,
} from './types.js';
import { IpfsCidV1, normalizeCidV1, cidToBytes32 } from '../../utils/cid-types.js';
import { getImplicationsTo } from '../conceptspace/queries.js';
import { SDKMachinery } from '../../machinery.js';
import {
  addCurrencyAmount,
  currencyTotalsToArray,
  ETH_CURRENCY,
  getCurrencyForTokenValue,
  getCurrencyKey,
  type Currency,
  type CurrencyAmountBigInt,
} from '../../utils/currency.js';
import {
  readOutstandingReimbursementTotal,
  readProjectFundingSnapshots,
  readProjectPaymentTokenInfo,
} from '../../utils/chain-reads.js';
import type { Address } from 'viem';
import { summarizeFunding } from '../../utils/funding-summary.js';
import {
  classifyAlignedProjectStatus,
  summarizeThresholdFunding,
} from '../lazy-giving/funding-summary.js';
// Keep existing consumer imports stable; lifecycle interpretation belongs to LazyGiving.
export {
  classifyAlignedProjectStatus,
  remainingToThresholdForProject,
} from '../lazy-giving/funding-summary.js';

function addAmountToCurrencyList(
  totals: CurrencyAmountBigInt[],
  currency: Currency,
  amount: bigint,
): CurrencyAmountBigInt[] {
  const map = new Map<string, CurrencyAmountBigInt>();
  for (const entry of totals) {
    map.set(getCurrencyKey(entry.currency), { ...entry });
  }
  addCurrencyAmount(map, currency, amount);
  return currencyTotalsToArray(map);
}

function compareCurrencyTotals(
  a: CurrencyAmountBigInt[],
  b: CurrencyAmountBigInt[],
): number | null {
  const normalize = (totals: CurrencyAmountBigInt[]) =>
    [...totals]
      .map((entry) => ({ key: getCurrencyKey(entry.currency), amount: entry.amount }))
      .sort((left, right) => left.key.localeCompare(right.key));

  const normalizedA = normalize(a);
  const normalizedB = normalize(b);

  if (normalizedA.length !== normalizedB.length) {
    return null;
  }

  for (let i = 0; i < normalizedA.length; i += 1) {
    if (normalizedA[i].key !== normalizedB[i].key) {
      return null;
    }
  }

  for (let i = 0; i < normalizedA.length; i += 1) {
    if (normalizedA[i].amount > normalizedB[i].amount) return -1;
    if (normalizedA[i].amount < normalizedB[i].amount) return 1;
  }

  return 0;
}

export type { TrustedAddressInput };
export {
  getAlignedProjects,
  getAlignedSubjects,
  getAlignmentAttestation,
  getAlignmentsByAttester,
  getProjectAlignment,
  getProjectStatements,
  getSubjectStatements,
};

async function fetchDecodedSuccessLifecycleEvents(
  machinery: SDKMachinery,
  params: Omit<EventQueryParams, 'eventName' | 'limit' | 'blockNumber_gte' | 'blockNumber_lte'>,
) {
  const [attestations, revocations] = await Promise.all([
    fetchEventsComplete(machinery, { ...params, eventName: 'SuccessAttestation' }),
    fetchEventsComplete(machinery, { ...params, eventName: 'SuccessRevoked' }),
  ]);
  return [
    ...attestations.map(decodeSuccessAttestationEvent).filter(
      (event): event is NonNullable<typeof event> => event !== null,
    ),
    ...revocations.map(decodeSuccessRevokedEvent).filter(
      (event): event is NonNullable<typeof event> => event !== null,
    ),
  ];
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function attestedWorkField(
  projects: Array<{ projectAddress: string; attestedWorkId?: string }>,
  projectAddress: string,
): { attestedWorkId?: string } {
  const match = projects.find((project) =>
    project.projectAddress.toLowerCase() === projectAddress.toLowerCase() && project.attestedWorkId);
  return match?.attestedWorkId ? { attestedWorkId: match.attestedWorkId } : {};
}

/** A project-address attestation names the project. Any other subject is a work hash. */
async function resolveAttestedProject(
  machinery: SDKMachinery,
  subjectId: string,
): Promise<{ projectAddress: `0x${string}`; attestedWorkId?: string } | null> {
  const direct = projectAddressFromAttestationSubject(subjectId);
  if (direct) return { projectAddress: direct };
  const hex = subjectId.trim().toLowerCase();
  const hash = (hex.startsWith('0x') ? hex : `0x${hex}`) as `0x${string}`;
  if (!/^0x[0-9a-f]{64}$/.test(hash)) return null;
  const registry = machinery.contractAddresses?.contentRegistry;
  if (!registry || !machinery.publicClient) return null;
  try {
    const project = await machinery.publicClient.readContract({
      address: registry,
      abi: ContentRegistryAbi,
      functionName: 'projectFor',
      args: [hash],
    } as never) as `0x${string}`;
    if (!project || project.toLowerCase() === ZERO_ADDRESS) return null;
    return { projectAddress: project, attestedWorkId: hash };
  } catch {
    return null;
  }
}

function dedupeAlignedProjects<T extends {
  projectAddress: string;
  alignmentType: 'direct' | 'indirect';
  attestedWorkId?: string;
  viaStatementCids?: string[];
}>(projects: T[]): T[] {
  const deduped = new Map<string, T>();

  for (const project of projects) {
    const key = `${project.projectAddress.toLowerCase()}:${project.attestedWorkId ?? ''}`;
    const existing = deduped.get(key);

    if (!existing || (existing.alignmentType === 'indirect' && project.alignmentType === 'direct')) {
      deduped.set(key, project);
      continue;
    }
    if (existing.alignmentType === 'indirect' && project.alignmentType === 'indirect') {
      const viaStatementCids = [...new Set([
        ...(existing.viaStatementCids ?? []),
        ...(project.viaStatementCids ?? []),
      ])];
      deduped.set(key, { ...existing, viaStatementCids });
    }
  }

  return [...deduped.values()];
}

export function noteIntentNoteLookupKey(attestation: { noteContract: string; noteId: string }): string {
  return `${attestation.noteContract.toLowerCase()}:${attestation.noteId}`;
}

// ============================================================================
// Indirect Alignment Queries (via Implication Graph) - Mixed approach
// ============================================================================

/**
 * Get subjects that are indirectly aligned with a statement via the implication graph.
 *
 * A subject is indirectly aligned with statement S2 if:
 * - The subject is directly aligned with statement S1
 * - S1 implies S2 (according to a trusted attester)
 */
export async function getIndirectlyAlignedSubjects(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedAlignmentAttesters?: TrustedAddressInput
): Promise<IndirectSubjectAlignment[]> {
  const trustedImplicationAttesterSet = normalizeTrustedAddresses(trustedImplicationAttesters);
  const implications = await getImplicationsTo(
    machinery,
    statementCid,
    trustedImplicationAttesterSet ? [...trustedImplicationAttesterSet] : undefined,
  );

  if (implications.length === 0) {
    return [];
  }

  const indirectAlignments: IndirectSubjectAlignment[] = [];

  for (const implication of implications) {
    const fromStatementCid = normalizeCidV1(implication.fromStatementCid);
    const alignments = await getAlignedSubjects(
      machinery,
      fromStatementCid,
      trustedAlignmentAttesters
    );

    for (const alignment of alignments) {
      indirectAlignments.push({
        subjectId: alignment.subjectId,
        directStatementCid: fromStatementCid,
        indirectStatementCid: statementCid,
        attester: alignment.attester,
      });
    }
  }

  return indirectAlignments;
}

// Backwards compatibility alias
export const getIndirectlyAlignedProjects = getIndirectlyAlignedSubjects;

// ============================================================================
// Success Attestation Queries
// ============================================================================

/** Get all success attestations for a specific statement. */
export async function getSuccessfulSubjects(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedSuccessAttesters?: TrustedAddressInput,
  topicStatementCid?: IpfsCidV1,
): Promise<SuccessAttestation[]> {
  const decodedEvents = await fetchDecodedSuccessLifecycleEvents(machinery, {
    topic3: cidToBytes32(statementCid),
  });

  let attestations = foldAlignmentAttestations(decodedEvents);
  if (topicStatementCid) {
    attestations = attestations.filter((attestation) =>
      attestation.topicStatementCid === topicStatementCid,
    );
  }

  const trustedAddresses = normalizeTrustedAddresses(trustedSuccessAttesters);
  if (trustedAddresses) {
    attestations = attestations.filter(a => trustedAddresses.has(a.attester.toLowerCase()));
  }

  return attestations.map(a => ({
    attester: a.attester,
    subjectId: a.subjectId,
    statementCid: a.statementCid,
    topicStatementCid: a.topicStatementCid || topicStatementCid,
    createdAt: a.createdAt,
    blockNumber: a.blockNumber,
  }));
}

/** Get successful subjects that propagate to a cause via implication attestations. */
export async function getSubjectSuccessStatements(
  machinery: SDKMachinery,
  subjectAddressOrId: string,
  trustedSuccessAttesters?: TrustedAddressInput,
): Promise<SuccessAttestation[]> {
  const subjectId = subjectAddressOrId.length === 42
    ? padAddressAsTopic(subjectAddressOrId as `0x${string}`)
    : subjectAddressOrId;

  const decodedEvents = await fetchDecodedSuccessLifecycleEvents(machinery, {
    topic2: subjectId as `0x${string}`,
  });

  let attestations = foldAlignmentAttestations(decodedEvents);
  const trustedAddresses = normalizeTrustedAddresses(trustedSuccessAttesters);
  if (trustedAddresses) {
    attestations = attestations.filter(a => trustedAddresses.has(a.attester.toLowerCase()));
  }

  return attestations.map(a => ({
    attester: a.attester,
    subjectId: a.subjectId,
    statementCid: a.statementCid,
    topicStatementCid: a.topicStatementCid,
    createdAt: a.createdAt,
    blockNumber: a.blockNumber,
  }));
}

export async function getIndirectlySuccessfulSubjects(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedSuccessAttesters?: TrustedAddressInput,
): Promise<IndirectSubjectSuccess[]> {
  const trustedImplicationAttesterSet = normalizeTrustedAddresses(trustedImplicationAttesters);
  const implications = await getImplicationsTo(
    machinery,
    statementCid,
    trustedImplicationAttesterSet ? [...trustedImplicationAttesterSet] : undefined,
  );

  const indirectSuccesses: IndirectSubjectSuccess[] = [];
  for (const implication of implications) {
    const fromStatementCid = normalizeCidV1(implication.fromStatementCid);
    const successes = await getSuccessfulSubjects(machinery, fromStatementCid, trustedSuccessAttesters);
    for (const success of successes) {
      indirectSuccesses.push({
        subjectId: success.subjectId,
        directStatementCid: fromStatementCid,
        indirectStatementCid: statementCid,
        attester: success.attester,
      });
    }
  }

  return indirectSuccesses;
}

function parseJsonBigIntArray(value: string): bigint[] {
  try {
    const parsed = JSON.parse(value) as Array<string | number>;
    return parsed.map((entry) => BigInt(entry));
  } catch {
    return [];
  }
}

/**
 * Per-attester transitive trust weights for success-confidence scoring.
 *
 * Accepts any iterable of `[address, score]` pairs, a `Map<string, number>`, or a plain address->score
 * record. Addresses are normalized to lowercase; scores should be the viewer's cumulative transitive
 * trust score for that attester (0-100, as produced by the Subjectiv trust graph).
 */
export type TrustWeightInput =
  | Iterable<readonly [string, number]>
  | Map<string, number>
  | Record<string, number>;

export function normalizeTrustWeights(trustWeights?: TrustWeightInput): Map<string, number> | null {
  if (!trustWeights) return null;

  const map = new Map<string, number>();
  const add = (address: string, score: number): void => {
    if (Number.isFinite(score) && score > 0) {
      map.set(address.toLowerCase(), score);
    }
  };

  if (trustWeights instanceof Map) {
    for (const [address, score] of trustWeights) add(address, score);
  } else if (Array.isArray(trustWeights)) {
    for (const [address, score] of trustWeights) add(address, score);
  } else {
    for (const [address, score] of Object.entries(trustWeights)) add(address, score);
  }

  return map.size > 0 ? map : null;
}

/**
 * Sum `factor` vouch-units across `attesters`, each scaled by its trust weight (0-100 -> 0-1).
 * A fully-trusted (100) direct vouch contributes `factor` units; weaker trust contributes proportionally
 * less. This keeps the weighted score on the same scale as the count-based score (a project backed only
 * by fully-trusted direct attesters scores the same as `directCount * factor`).
 */
function weightedVouchSum(attesters: Set<string>, weights: Map<string, number>, factor: number): number {
  let sum = 0;
  for (const attester of attesters) {
    const score = weights.get(attester.toLowerCase()) ?? 0;
    sum += (factor * score) / 100;
  }
  return sum;
}

/**
 * Success confidence score used to rank successful projects on a cause board.
 *
 * Without trust weights this is the flat vouch count `directAttesters*2 + indirectAttesters*1`
 * (direct vouches count twice as much as implication-derived vouches). When `trustWeights` are
 * supplied, each vouch is scaled by the viewer's transitive trust score for its attester, so a vouch
 * from the core of the viewer's network counts more than one from the periphery. The weighted score
 * stays on the same scale: if every attester is fully trusted (weight 100) it equals the count-based
 * score, and weaker trust discounts proportionally.
 */
export function calculateSuccessConfidenceScore(
  success: { directAttesters: Iterable<string>; indirectAttesters: Iterable<string> },
  trustWeights?: TrustWeightInput,
): bigint {
  const directAttesters = new Set(success.directAttesters);
  const indirectAttesters = new Set(success.indirectAttesters);
  const weights = normalizeTrustWeights(trustWeights);
  if (weights) {
    const weighted =
      weightedVouchSum(directAttesters, weights, 2) +
      weightedVouchSum(indirectAttesters, weights, 1);
    return BigInt(Math.round(weighted));
  }
  return BigInt(directAttesters.size * 2 + indirectAttesters.size);
}

async function getReceiptReimbursementSnapshot(machinery: SDKMachinery, projectAddress: string) {
  const project = await getProject(machinery, projectAddress);
  if (!project?.erc1155Address) {
    return { outstandingReceipts: 0n, outstandingUnreimbursedAmount: 0n, scoutRecords: [] };
  }

  // Receipt counts are permanent recognition of early contributions; unreimbursed
  // amounts come from the reimbursement waterfall (early − retro − withdrawn).
  const [contributions, reimbursement] = await Promise.all([
    getProjectContributions(machinery, projectAddress),
    getProjectReimbursementSnapshot(machinery, projectAddress),
  ]);

  const outstandingReceipts = contributions.reduce((total, contribution) => (
    total + parseJsonBigIntArray(contribution.tokenCounts).reduce((sum, count) => sum + count, 0n)
  ), 0n);

  const outstandingUnreimbursedAmount = BigInt(reimbursement.project.outstandingReimbursement || '0');
  const scoutRecords = reimbursement.contributors
    .map((contributor) => {
      const scoutedAmount = BigInt(contributor.earlyContribution || '0');
      const reimbursedAmount = BigInt(contributor.withdrawnAmount || '0');
      const forgoneAmount = BigInt(contributor.forgoneAmount || '0');
      const outstandingAmount = scoutedAmount > reimbursedAmount + forgoneAmount
        ? scoutedAmount - reimbursedAmount - forgoneAmount
        : 0n;
      return {
        scout: contributor.contributor,
        scoutedAmount: scoutedAmount.toString(),
        reimbursedAmount: reimbursedAmount.toString(),
        outstandingAmount: outstandingAmount.toString(),
      };
    })
    .filter((record) => BigInt(record.scoutedAmount) > 0n)
    .sort((a, b) => {
      const outstandingA = BigInt(a.outstandingAmount);
      const outstandingB = BigInt(b.outstandingAmount);
      if (outstandingA > outstandingB) return -1;
      if (outstandingA < outstandingB) return 1;
      return a.scout.localeCompare(b.scout);
    });

  return {
    outstandingReceipts,
    outstandingUnreimbursedAmount,
    scoutRecords,
  };
}

type SuccessVouchedProjectRow = SuccessfulProjectForCause;

function hadEarlyContributions(row: {
  outstandingReceipts: string;
  scoutRecords: Array<{ scoutedAmount: string }>;
}): boolean {
  if (BigInt(row.outstandingReceipts) > 0n) return true;
  return row.scoutRecords.some((record) => BigInt(record.scoutedAmount) > 0n);
}

async function listSuccessVouchedProjectsForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedSuccessAttesters?: TrustedAddressInput,
  trustWeights?: TrustWeightInput,
): Promise<SuccessVouchedProjectRow[]> {
  const weightsMap = normalizeTrustWeights(trustWeights);
  const [directSuccesses, indirectSuccesses] = await Promise.all([
    getSuccessfulSubjects(machinery, statementCid, trustedSuccessAttesters),
    getIndirectlySuccessfulSubjects(machinery, statementCid, trustedImplicationAttesters, trustedSuccessAttesters),
  ]);

  const projectMap = new Map<string, { successType: 'direct' | 'indirect'; directAttesters: Set<string>; indirectAttesters: Set<string> }>();
  for (const success of directSuccesses) {
    const key = success.subjectId.toLowerCase();
    const entry = projectMap.get(key) ?? { successType: 'direct' as const, directAttesters: new Set<string>(), indirectAttesters: new Set<string>() };
    entry.successType = 'direct';
    entry.directAttesters.add(success.attester);
    projectMap.set(key, entry);
  }
  for (const success of indirectSuccesses) {
    const key = success.subjectId.toLowerCase();
    const entry = projectMap.get(key) ?? { successType: 'indirect' as const, directAttesters: new Set<string>(), indirectAttesters: new Set<string>() };
    entry.indirectAttesters.add(success.attester);
    projectMap.set(key, entry);
  }

  const projects = (await Promise.all([...projectMap.entries()].map(async ([subjectId, success]) => {
    const resolved = await resolveAttestedProject(machinery, subjectId);
    if (!resolved) return null;
    return { ...resolved, success };
  }))).filter((row): row is NonNullable<typeof row> => row !== null);

  const rows = await Promise.all(projects.map(async ({ projectAddress, attestedWorkId, success }) => {
    const [project, reimbursement] = await Promise.all([
      getProject(machinery, projectAddress).catch(() => null),
      // A failed read is not "nothing owed": leave the project off the board instead.
      getReceiptReimbursementSnapshot(machinery, projectAddress).catch(() => null),
    ]);
    if (!project || !reimbursement) return null;
    return {
      projectAddress: project.id,
      successType: success.successType,
      fundingCurrency: project.fundingCurrency,
      totalReceived: project.totalReceived,
      threshold: project.threshold,
      deadline: project.deadline,
      outstandingReceipts: reimbursement.outstandingReceipts.toString(),
      outstandingUnreimbursedAmount: reimbursement.outstandingUnreimbursedAmount.toString(),
      scoutRecords: reimbursement.scoutRecords,
      successConfidenceScore: calculateSuccessConfidenceScore(success, weightsMap ?? undefined).toString(),
      successConfidenceBasis: (weightsMap ? 'trust-weighted' : 'attester-count') as 'trust-weighted' | 'attester-count',
      successAttesters: [...new Set([...success.directAttesters, ...success.indirectAttesters])],
      ...(attestedWorkId ? { attestedWorkId } : {}),
    };
  }));

  return rows.filter((row): row is SuccessVouchedProjectRow => row !== null);
}

/**
 * Get projects that have trusted success attestations for a cause and still have
 * outstanding unreimbursed early contributions (not merely permanent receipt tokens).
 */
export async function getSuccessfulProjectsForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedSuccessAttesters?: TrustedAddressInput,
  trustWeights?: TrustWeightInput,
): Promise<SuccessfulProjectForCause[]> {
  const rows = await listSuccessVouchedProjectsForCause(
    machinery,
    statementCid,
    trustedImplicationAttesters,
    trustedSuccessAttesters,
    trustWeights,
  );

  return rows
    // Drop fully reimbursed (or never-scouted) successes; receipt tokens are permanent
    // and must not keep a project listed after outstanding unreimbursed money hits zero.
    .filter((row) => BigInt(row.outstandingUnreimbursedAmount) > 0n)
    .sort((a, b) => {
      const scoreA = BigInt(a.outstandingUnreimbursedAmount) * BigInt(a.successConfidenceScore);
      const scoreB = BigInt(b.outstandingUnreimbursedAmount) * BigInt(b.successConfidenceScore);
      if (scoreA > scoreB) return -1;
      if (scoreA < scoreB) return 1;
      return a.projectAddress.localeCompare(b.projectAddress);
    });
}

/**
 * Success-vouched projects for a cause whose early contributors have been made whole
 * (`outstandingUnreimbursedAmount === 0`). Never-scouted successes are omitted so the
 * cause-board "Fully reimbursed" tab is not just "raised enough money."
 */
export async function getFullyReimbursedProjectsForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedSuccessAttesters?: TrustedAddressInput,
  trustWeights?: TrustWeightInput,
): Promise<SuccessfulProjectForCause[]> {
  const rows = await listSuccessVouchedProjectsForCause(
    machinery,
    statementCid,
    trustedImplicationAttesters,
    trustedSuccessAttesters,
    trustWeights,
  );

  return rows
    .filter((row) => BigInt(row.outstandingUnreimbursedAmount) === 0n && hadEarlyContributions(row))
    .sort((a, b) => {
      const scoreA = BigInt(a.successConfidenceScore);
      const scoreB = BigInt(b.successConfidenceScore);
      if (scoreA > scoreB) return -1;
      if (scoreA < scoreB) return 1;
      return a.projectAddress.localeCompare(b.projectAddress);
    });
}

// ============================================================================
// Aggregated Funding Metrics (E2) - Event Cache + Chain Reads
// ============================================================================

/** Outstanding reimbursement, or `null` when it could not be read (never a fake zero). */
async function readUnreimbursedForProject(
  machinery: SDKMachinery,
  projectAddress: string,
): Promise<bigint | null> {
  try {
    if (machinery.publicClient) {
      return await readOutstandingReimbursementTotal(machinery, projectAddress as Address);
    }
    const state = await getProjectReimbursementState(machinery, projectAddress);
    return BigInt(state.outstandingReimbursement || '0');
  } catch (err) {
    console.warn(`Could not read reimbursement for ${projectAddress}:`, err);
    return null;
  }
}

/** A project as returned by {@link getAllAlignedProjectsForCause}. */
export interface AlignedProjectFunding {
  projectAddress: string;
  fundingCurrency: Currency;
  totalReceived: string;
  threshold: string;
  deadline: string;
  conditionStatus?: 'active' | 'succeeded' | 'refunding';
}

/** The per-project portion of {@link CauseFundingMetrics} (everything but notes). */
export type AlignedProjectFundingTotals = Pick<
  CauseFundingMetrics,
  'totalRaisedAcrossProjects' | 'remainingToThreshold' | 'totalUnreimbursed' | 'projectCount' | 'projectsNeedingFunding' | 'projectsNeedingReimbursement' | 'projectsWithUnknownReimbursement'
>;

/**
 * Fold funding totals over an explicit list of projects.
 *
 * Split out from {@link getTotalFundingForCause} because alignment attaches to
 * *statements*, not to causes: a cause page showing totals across several
 * planks must first dedupe by project address, since one project aligned with
 * two planks is one project's worth of money, not two. Callers that have
 * already deduped pass the result here rather than summing per-statement
 * metrics, which would double-count.
 */
export async function foldAlignedProjectFunding(
  machinery: SDKMachinery,
  projects: AlignedProjectFunding[],
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<AlignedProjectFundingTotals> {
  // This entry point accepts the existing assurance product's snapshots. Keep
  // its chain/event reads here; shared aggregation consumes only presentation data.
  const summaries = await Promise.all(projects.map(async (project) => {
    const succeeded = classifyAlignedProjectStatus(project, nowSeconds) === 'succeeded';
    const outstanding = succeeded
      ? await readUnreimbursedForProject(machinery, project.projectAddress)
      : 0n;
    return summarizeThresholdFunding(project, nowSeconds, { outstanding });
  }));
  const { remainingToGoal, ...totals } = summarizeFunding(summaries);
  return { ...totals, remainingToThreshold: remainingToGoal };
}

/**
 * Get total funding raised for a cause (across all aligned projects).
 * Includes both direct and indirect alignments.
 */
export async function getTotalFundingForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedAlignmentAttesters?: TrustedAddressInput
): Promise<CauseFundingMetrics> {
  const allAlignedProjects = await getAllAlignedProjectsForCause(
    machinery,
    statementCid,
    trustedImplicationAttesters,
    trustedAlignmentAttesters
  );

  const projectTotals = await foldAlignedProjectFunding(machinery, allAlignedProjects);

  const noteTotals = new Map<string, CurrencyAmountBigInt>();
  let noteCount = 0;
  // Earmarks are exact-note/exact-cause attestations; implication expansion would
  // claim intent the contributor did not state.
  const noteAggregates = [await getNoteIntentAggregate(machinery, statementCid)];
  let noteContributorCount = 0;
  for (const aggregate of noteAggregates) {
    noteCount += aggregate.noteCount;
    noteContributorCount += aggregate.contributorCount;
    for (const currency of aggregate.currencies) {
      addCurrencyAmount(noteTotals, getCurrencyForTokenValue({
        token: currency.tokenAddress,
        tokenType: 0,
      }), BigInt(currency.amount));
    }
  }

  return {
    ...projectTotals,
    totalAvailableFromNotes: currencyTotalsToArray(noteTotals),
    noteCount,
    noteContributorCount,
  };
}

/**
 * Get all projects aligned with a cause (both direct and indirect).
 * Returns projects with their alignment type and total raised.
 */
export async function getAllAlignedProjectsForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedAlignmentAttesters?: TrustedAddressInput
): Promise<Array<{
  projectAddress: string;
  alignmentType: 'direct' | 'indirect';
  /** Implying statements this project is aligned with, when alignment is indirect. */
  viaStatementCids?: string[];
  fundingCurrency: Currency;
  totalReceived: string;
  threshold: string;
  deadline: string;
  conditionStatus?: 'active' | 'succeeded' | 'refunding';
  /** Unix seconds or the project fold's createdAt string, from this read. */
  createdAt?: string;
}>> {
  const directAlignments = await getAlignedSubjects(
    machinery,
    statementCid,
    trustedAlignmentAttesters
  );

  const indirectAlignments = await getIndirectlyAlignedSubjects(
    machinery,
    statementCid,
    trustedImplicationAttesters,
    trustedAlignmentAttesters
  );

  const projectMap = new Map<string, { alignmentType: 'direct' | 'indirect'; viaStatementCids: string[] }>();
  directAlignments.forEach(a =>
    projectMap.set(a.subjectId.toLowerCase(), { alignmentType: 'direct', viaStatementCids: [] })
  );
  indirectAlignments.forEach(a => {
    const addr = a.subjectId.toLowerCase();
    const existing = projectMap.get(addr);
    if (!existing) {
      projectMap.set(addr, { alignmentType: 'indirect', viaStatementCids: [a.directStatementCid] });
      return;
    }
    if (existing.alignmentType === 'indirect' && !existing.viaStatementCids.includes(a.directStatementCid)) {
      existing.viaStatementCids.push(a.directStatementCid);
    }
  });

  const alignedProjects = (await Promise.all([...projectMap.entries()].map(async ([subjectId, alignment]) => {
    const resolved = await resolveAttestedProject(machinery, subjectId);
    if (!resolved) return null;
    return { ...resolved, ...alignment };
  }))).filter((row): row is NonNullable<typeof row> => row !== null);

  if (alignedProjects.length === 0) {
    return [];
  }

  if (machinery.publicClient) {
    const initializedEvents = await Promise.all(
      alignedProjects.map(async ({ projectAddress }) => {
        const events = await fetchEvents(machinery, {
          contractAddress: projectAddress,
          eventName: 'AssuranceContractInitialized',
          limit: 1,
        });

        const decoded = events
          .map((event) => decodeAssuranceContractInitializedEvent(event))
          .find((event): event is NonNullable<typeof event> => event !== null);

        return decoded
          ? { projectAddress, conditionAddress: decoded.condition, createdAt: decoded.blockTimestamp.toString() }
          : null;
      }),
    );

    const projectsWithCondition = initializedEvents.filter(
      (project): project is NonNullable<typeof project> => project !== null,
    );

    if (projectsWithCondition.length === 0) {
      return [];
    }

    const projectAlignment = new Map(
      alignedProjects.map((project) => [project.projectAddress.toLowerCase(), project]),
    );
    const createdAtByProject = new Map(
      projectsWithCondition.map((project) => [project.projectAddress.toLowerCase(), project.createdAt]),
    );
    const snapshots = await readProjectFundingSnapshots(machinery, projectsWithCondition);
    const paymentTokenInfo = await Promise.all(
      snapshots.map((snapshot) => readProjectPaymentTokenInfo(machinery, snapshot.projectAddress)),
    );

    return dedupeAlignedProjects(snapshots.map((snapshot, index) => {
      const alignment = projectAlignment.get(snapshot.projectAddress.toLowerCase());
      return {
      projectAddress: snapshot.projectAddress,
      alignmentType: alignment?.alignmentType ?? 'direct',
      viaStatementCids: alignment?.viaStatementCids ?? [],
      fundingCurrency: paymentTokenInfo[index]?.currency ?? ETH_CURRENCY,
      totalReceived: snapshot.totalReceived.toString(),
      threshold: snapshot.threshold.toString(),
      deadline: snapshot.deadline.toString(),
      ...(snapshot.conditionStatus ? { conditionStatus: snapshot.conditionStatus } : {}),
      createdAt: createdAtByProject.get(snapshot.projectAddress.toLowerCase()),
      ...attestedWorkField(alignedProjects, snapshot.projectAddress),
    };
    }));
  }

  const projects = await Promise.all(
    alignedProjects.map(async ({ projectAddress, alignmentType, viaStatementCids, attestedWorkId }) => {
      const project = await getProject(machinery, projectAddress);
      if (!project) return null;

      return {
        projectAddress: project.id,
        alignmentType,
        viaStatementCids,
        fundingCurrency: project.fundingCurrency,
        totalReceived: project.totalReceived,
        threshold: project.threshold,
        deadline: project.deadline,
        ...(project.conditionStatus ? { conditionStatus: project.conditionStatus } : {}),
        ...(project.createdAt ? { createdAt: project.createdAt } : {}),
        ...(attestedWorkId ? { attestedWorkId } : {}),
      };
    }),
  );

  return dedupeAlignedProjects(
    projects.filter((project): project is NonNullable<typeof project> => project !== null),
  );
}

// ============================================================================
// Contributor Leaderboards (E3) - Event Cache + Chain Reads
// ============================================================================

type AlignedProjectForCause = Awaited<ReturnType<typeof getAllAlignedProjectsForCause>>[number];

function statementCidList(statementCid: IpfsCidV1 | readonly IpfsCidV1[]): IpfsCidV1[] {
  return [...new Set(Array.isArray(statementCid) ? statementCid : [statementCid])];
}

/**
 * Union of projects aligned with any of the given statements, deduped by address.
 * Direct alignment wins when the same project is both direct and indirect.
 */
async function getUnionAlignedProjectsForStatements(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1 | readonly IpfsCidV1[],
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedAlignmentAttesters?: TrustedAddressInput,
): Promise<AlignedProjectForCause[]> {
  const cids = statementCidList(statementCid);
  if (cids.length === 0) return [];
  if (cids.length === 1) {
    return getAllAlignedProjectsForCause(
      machinery,
      cids[0]!,
      trustedImplicationAttesters,
      trustedAlignmentAttesters,
    );
  }

  const perStatement = await Promise.all(
    cids.map((cid) =>
      getAllAlignedProjectsForCause(
        machinery,
        cid,
        trustedImplicationAttesters,
        trustedAlignmentAttesters,
      ),
    ),
  );
  const byAddress = new Map<string, AlignedProjectForCause>();
  for (const aligned of perStatement) {
    for (const project of aligned) {
      const key = project.projectAddress.toLowerCase();
      const existing = byAddress.get(key);
      if (!existing || (existing.alignmentType === 'indirect' && project.alignmentType === 'direct')) {
        byAddress.set(key, project);
        continue;
      }
      if (existing.alignmentType === 'indirect' && project.alignmentType === 'indirect') {
        byAddress.set(key, {
          ...existing,
          viaStatementCids: [...new Set([...(existing.viaStatementCids ?? []), ...(project.viaStatementCids ?? [])])],
        });
      }
    }
  }
  return [...byAddress.values()];
}

/**
 * Get top contributors for one or more statements (across all aligned projects).
 * Multiple statements are unioned by project address so a donor is not counted twice
 * for a project that advances more than one plank.
 */
export async function getTopContributorsForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1 | readonly IpfsCidV1[],
  limit: number = 10,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedAlignmentAttesters?: TrustedAddressInput
): Promise<ContributorStats[]> {
  const alignedProjects = await getUnionAlignedProjectsForStatements(
    machinery,
    statementCid,
    trustedImplicationAttesters,
    trustedAlignmentAttesters
  );

  if (alignedProjects.length === 0) {
    return [];
  }

  const contributorMap = new Map<string, ContributorStats>();

  const projectHistories = await Promise.all(
    alignedProjects.map(async (project) => {
      const [contributions, refunds] = await Promise.all([
        getProjectContributions(machinery, project.projectAddress),
        getProjectRefunds(machinery, project.projectAddress),
      ]);

      return { project, contributions, refunds };
    }),
  );

  for (const { project, contributions, refunds } of projectHistories) {

    // Build per-contributor refund totals for this project
    const refundsByContributor = new Map<string, bigint>();
    for (const refund of refunds) {
      const addr = refund.contributor.toLowerCase();
      refundsByContributor.set(addr, (refundsByContributor.get(addr) ?? 0n) + BigInt(refund.totalRefund));
    }

    // Aggregate contributions per contributor for this project
    const projectContributors = new Map<string, { totalContributed: bigint; count: number; firstAt?: bigint; lastAt?: bigint }>();
    for (const c of contributions) {
      const addr = c.contributor.toLowerCase();
      const existing = projectContributors.get(addr);
      const ts = BigInt(c.createdAt);
      if (existing) {
        existing.totalContributed += BigInt(c.totalCost);
        existing.count += 1;
        if (ts < (existing.firstAt ?? ts + 1n)) existing.firstAt = ts;
        if (ts > (existing.lastAt ?? 0n)) existing.lastAt = ts;
      } else {
        projectContributors.set(addr, { totalContributed: BigInt(c.totalCost), count: 1, firstAt: ts, lastAt: ts });
      }
    }

    // Merge into the cross-project contributorMap
    for (const [contributor, stats] of projectContributors.entries()) {
      const totalRefunded = refundsByContributor.get(contributor) ?? 0n;
      const netContribution = stats.totalContributed - totalRefunded;
      const existing = contributorMap.get(contributor);

      if (existing) {
        existing.totalContributed = addAmountToCurrencyList(
          existing.totalContributed,
          project.fundingCurrency,
          stats.totalContributed,
        );
        existing.totalRefunded = addAmountToCurrencyList(
          existing.totalRefunded,
          project.fundingCurrency,
          totalRefunded,
        );
        existing.netContribution = addAmountToCurrencyList(
          existing.netContribution,
          project.fundingCurrency,
          netContribution,
        );
        existing.contributionCount += stats.count;
        existing.projectsContributedTo += 1;

        if (stats.firstAt !== undefined) {
          if (!existing.firstContributionAt || stats.firstAt < existing.firstContributionAt) {
            existing.firstContributionAt = stats.firstAt;
          }
        }
        if (stats.lastAt !== undefined) {
          if (!existing.lastContributionAt || stats.lastAt > existing.lastContributionAt) {
            existing.lastContributionAt = stats.lastAt;
          }
        }
      } else {
        contributorMap.set(contributor, {
          contributor,
          totalContributed: addAmountToCurrencyList([], project.fundingCurrency, stats.totalContributed),
          totalRefunded: addAmountToCurrencyList([], project.fundingCurrency, totalRefunded),
          netContribution: addAmountToCurrencyList([], project.fundingCurrency, netContribution),
          contributionCount: stats.count,
          firstContributionAt: stats.firstAt,
          lastContributionAt: stats.lastAt,
          projectsContributedTo: 1,
        });
      }
    }
  }

  return Array.from(contributorMap.values())
    .sort((a, b) => {
      const comparableAmounts = compareCurrencyTotals(a.netContribution, b.netContribution);
      if (comparableAmounts !== null) {
        return comparableAmounts;
      }

      if (a.projectsContributedTo !== b.projectsContributedTo) {
        return b.projectsContributedTo - a.projectsContributedTo;
      }
      if (a.contributionCount !== b.contributionCount) {
        return b.contributionCount - a.contributionCount;
      }
      if ((a.lastContributionAt ?? 0n) > (b.lastContributionAt ?? 0n)) return -1;
      if ((a.lastContributionAt ?? 0n) < (b.lastContributionAt ?? 0n)) return 1;
      return a.contributor.localeCompare(b.contributor);
    })
    .slice(0, limit);
}

/**
 * Get a user's contribution rank for a specific cause.
 */
export async function getUserContributionRankForCause(
  machinery: SDKMachinery,
  statementCid: IpfsCidV1 | readonly IpfsCidV1[],
  userAddress: string,
  trustedImplicationAttesters?: TrustedAddressInput,
  trustedAlignmentAttesters?: TrustedAddressInput
): Promise<{
  rank: number;
  stats: ContributorStats | null;
  totalContributors: number;
} | null> {
  const allContributors = await getTopContributorsForCause(
    machinery,
    statementCid,
    1000000,
    trustedImplicationAttesters,
    trustedAlignmentAttesters
  );

  const userAddr = userAddress.toLowerCase();
  const userIndex = allContributors.findIndex(c => c.contributor.toLowerCase() === userAddr);

  if (userIndex === -1) {
    return {
      rank: 0,
      stats: null,
      totalContributors: allContributors.length,
    };
  }

  return {
    rank: userIndex + 1,
    stats: allContributors[userIndex],
    totalContributors: allContributors.length,
  };
}
