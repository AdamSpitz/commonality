/**
 * LazyGiving queries — event cache + folds (no GraphQL)
 */

import {
  type Project,
  type ProjectToken,
  type Contribution,
  type Refund,
  type ProjectFilterOptions,
  type ProjectSortField,
  type SortDirection,
  type ProjectWithMetrics,
  type ProjectReimbursementState,
  type ContributorReimbursementState,
} from './types.js';
import { SDKMachinery } from '../../machinery.js';
import {
  fetchEvents,
  fetchEventsComplete,
  readFinalizedThrough,
  indexerUpstreamId,
  fetchLazyGivingProjectEvents,
  fetchAllBoughtEvents,
  padAddressAsTopic,
} from '../../utils/eventCacheClient.js';
import {
  decodeLazyGivingAssuranceContractCreatedEvent,
  decodeProjectCreatedEvent,
  decodeCreatorContractCreatedEvent,
  decodeAssuranceContractInitializedEvent,
  decodeContractMetadataUpdatedEvent,
  decodeERC1155OfferedEvent,
  decodeERC1155BoughtEvent,
  decodeERC1155SoldEvent,
  decodeAssuranceContractWithdrawalEvent,
  decodeRetroactiveDonationReceivedEvent,
  decodeReimbursementWithdrawnEvent,
  decodeReimbursementForgoneEvent,
} from '../../utils/eventDecoder.js';
import { foldStoreKey, runResumableFold } from '../../utils/resumableFold.js';
import {
  foldProject,
  PROJECT_FOLD_VERSION,
  foldProjectTokens,
  foldContributionsFromEvents,
  type ProjectEvent,
  type ProjectAccumulator,
  foldReimbursements,
  type ReimbursementEvent,
} from './folds.js';
import { readConditionParams, readConditionStatus, readProjectPaymentTokenInfo } from '../../utils/chain-reads.js';
import { ETH_CURRENCY, type Currency } from '../../utils/currency.js';
import { decodePoolEvents, foldReimbursementPools } from './pools.js';
import { AssuranceContractAbi } from '../../abis.js';

async function fetchAndDecodeProjectEvents(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
  options?: { blockNumber_gte?: string }
): Promise<ProjectEvent[]> {
  const rawEvents = await fetchLazyGivingProjectEvents(machinery, assuranceContractAddress, {
    blockNumber_gte: options?.blockNumber_gte,
  });
  const projectEvents: ProjectEvent[] = [];
  for (const raw of rawEvents) {
    switch (raw.eventName) {
      case 'ProjectCreated': {
        const d = decodeProjectCreatedEvent(raw);
        if (d) projectEvents.push({ type: 'created', event: d });
        break;
      }
      case 'LazyGivingAssuranceContractCreated': {
        const d = decodeLazyGivingAssuranceContractCreatedEvent(raw);
        if (d) projectEvents.push({ type: 'created', event: d });
        break;
      }
      case 'CreatorContractCreated':
      case 'CreatorContractCreatedV2': {
        const d = decodeCreatorContractCreatedEvent(raw);
        if (d) {
          projectEvents.push({
            type: 'created',
            event: {
              ...d,
              assuranceContract: d.contractAddress,
              deployer: d.creator,
            },
          });
        }
        break;
      }
      case 'AssuranceContractInitialized': {
        const d = decodeAssuranceContractInitializedEvent(raw);
        if (d) projectEvents.push({ type: 'initialized', event: d });
        break;
      }
      case 'ContractMetadataUpdated': {
        const d = decodeContractMetadataUpdatedEvent(raw);
        if (d) projectEvents.push({ type: 'metadataUpdated', event: d });
        break;
      }
      case 'ERC1155Offered': {
        const d = decodeERC1155OfferedEvent(raw);
        if (d) projectEvents.push({ type: 'tokenOffered', event: d });
        break;
      }
      case 'ERC1155Bought': {
        const d = decodeERC1155BoughtEvent(raw);
        if (d) projectEvents.push({ type: 'bought', event: d });
        break;
      }
      case 'ERC1155Sold': {
        const d = decodeERC1155SoldEvent(raw);
        if (d) projectEvents.push({ type: 'sold', event: d });
        break;
      }
      case 'PoolClaimed':
      case 'AssuranceContractWithdrawal': {
        const d = decodeAssuranceContractWithdrawalEvent(raw);
        if (d) projectEvents.push({ type: 'withdrawal', event: d });
        break;
      }
    }
  }
  return projectEvents.sort((a, b) => {
    const bn = Number(a.event.blockNumber - b.event.blockNumber);
    return bn !== 0 ? bn : a.event.logIndex - b.event.logIndex;
  });
}

async function readSettlementCurrency(
  machinery: SDKMachinery,
  contractAddress: string,
): Promise<Currency> {
  if (!machinery.publicClient) return ETH_CURRENCY;
  const tokenInfo = await readProjectPaymentTokenInfo(machinery, contractAddress as `0x${string}`);
  return tokenInfo?.currency ?? ETH_CURRENCY;
}

// ============================================================================
// LazyGiving Queries
// ============================================================================

export interface ProjectFoldResult {
  project: Project;
  accumulator: ProjectAccumulator;
}

function emptyProjectAccumulator(): ProjectAccumulator {
  return {
    foldVersion: PROJECT_FOLD_VERSION,
    id: '',
    erc1155Address: '',
    recipient: '',
    conditionAddress: null,
    metadataCid: undefined,
    createdAt: undefined,
    blockNumber: undefined,
    lastEventBlockNumber: undefined,
    lastEventLogIndex: undefined,
    totalReceived: 0n,
  };
}

function serializeProjectAccumulator(accumulator: ProjectAccumulator): unknown {
  return { ...accumulator, totalReceived: accumulator.totalReceived.toString() };
}

function deserializeProjectAccumulator(raw: unknown): ProjectAccumulator {
  const record = raw as ProjectAccumulator & { totalReceived: string | bigint };
  return {
    ...emptyProjectAccumulator(),
    ...record,
    foldVersion: PROJECT_FOLD_VERSION,
    totalReceived: typeof record.totalReceived === 'bigint' ? record.totalReceived : BigInt(record.totalReceived),
  };
}

/**
 * Fold a project and return the resumable accumulator alongside the view model.
 *
 * The fold store on the machinery (or the process default) keeps finalized history.
 */
export async function getProjectFold(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
): Promise<ProjectFoldResult | null> {
  const fundingCurrency = await readSettlementCurrency(machinery, assuranceContractAddress);
  const folded = await runResumableFold<ProjectEvent, ProjectAccumulator, { project: Omit<Project, 'threshold' | 'deadline'> | null; accumulator: ProjectAccumulator }>({
    id: 'project',
    version: PROJECT_FOLD_VERSION,
    key: foldStoreKey({
      chainId: machinery.defaultChainId ?? 0,
      eventCacheUrl: machinery.eventCacheUrl ?? '',
      contracts: [
        machinery.contractAddresses?.assuranceContractFactory ?? '',
        assuranceContractAddress,
      ],
      id: 'project',
      version: PROJECT_FOLD_VERSION,
      upstreamId: await indexerUpstreamId(machinery),
    }),
    store: machinery.foldStore,
    empty: emptyProjectAccumulator,
    fetch: async cursor => ({
      events: await fetchAndDecodeProjectEvents(machinery, assuranceContractAddress, {
        blockNumber_gte: cursor?.blockNumber,
      }),
      finalizedThrough: await readFinalizedThrough(machinery, 'ProjectCreated'),
    }),
    position: event => ({
      blockNumber: event.event.blockNumber.toString(),
      logIndex: event.event.logIndex,
    }),
    step: (accumulator, events) => foldProject(events, accumulator, fundingCurrency).accumulator,
    serialize: serializeProjectAccumulator,
    deserialize: deserializeProjectAccumulator,
    finish: accumulator => ({
      project: foldProject([], accumulator, fundingCurrency).project,
      accumulator,
    }),
  });
  const { project: partial, accumulator } = folded;
  if (!partial) return null;

  let threshold = '0';
  let deadline = '0';
  let conditionStatus: Project['conditionStatus'];
  if (machinery.publicClient && partial.conditionAddress) {
    try {
      const [params, status] = await Promise.all([
        readConditionParams(machinery, partial.conditionAddress as `0x${string}`),
        readConditionStatus(machinery, partial.conditionAddress as `0x${string}`),
      ]);
      threshold = params.threshold.toString();
      deadline = params.deadline.toString();
      if (typeof status.hasSucceeded === 'boolean' && typeof status.hasFailed === 'boolean') {
        conditionStatus = status.hasSucceeded ? 'succeeded' : status.hasFailed ? 'refunding' : 'active';
      }
    } catch {
      // publicClient not configured or read failed — leave as '0'
    }
  }

  if (machinery.publicClient) {
    try {
    const status = await machinery.publicClient.multicall({ allowFailure: true, authorizationList: undefined, contracts: [
      { address: assuranceContractAddress as `0x${string}`, abi: AssuranceContractAbi, functionName: 'hasSucceeded' },
      { address: assuranceContractAddress as `0x${string}`, abi: AssuranceContractAbi, functionName: 'hasFailed' },
    ] });
    if (status[0]?.status === 'success' && status[1]?.status === 'success') {
      conditionStatus = status[0].result ? 'succeeded' : status[1].result ? 'refunding' : 'active';
    }
    } catch { /* Legacy markets retain their condition-level reads. */ }
  }
  return { project: { ...partial, threshold, deadline, ...(conditionStatus ? { conditionStatus } : {}) }, accumulator };
}

/**
 * Get a crowdfunding project by its assurance contract address.
 *
 * Fetches and folds all project events, then reads threshold/deadline
 * from the on-chain condition contract if a publicClient is available.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param assuranceContractAddress - Address of the project's assurance contract
 *
 * Resume uses the machinery fold store. Callers do not pass an accumulator.
 *
 * @returns The project, or null if no creation event exists
 */
export async function getProject(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
): Promise<Project | null> {
  const folded = await getProjectFold(machinery, assuranceContractAddress);
  return folded?.project ?? null;
}

/**
 * Get all crowdfunding projects created through the factory.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @returns Array of all projects
 */
export async function getAllProjects(
  machinery: SDKMachinery
): Promise<Project[]> {
  if (machinery.offThreadGlobalFold) {
    return machinery.offThreadGlobalFold('getAllProjects', []) as Promise<Project[]>;
  }
  const projectAddresses = await getAllProjectAddresses(machinery);
  const projects = await Promise.all(
    projectAddresses.map(addr => getProject(machinery, addr))
  );
  return projects.filter((p): p is Project => p !== null);
}

/**
 * Get all project assurance-contract addresses created through the factory.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @returns Array of assurance-contract addresses in creation order
 */
export async function getAllProjectAddresses(
  machinery: SDKMachinery
): Promise<string[]> {
  const [lazyGivingEvents, projectFactoryEvents, creatorEvents] = await Promise.all([
    fetchEventsComplete(machinery, { eventName: 'LazyGivingAssuranceContractCreated' }),
    fetchEventsComplete(machinery, { eventName: 'ProjectCreated' }),
    fetchEventsComplete(machinery, { eventName: 'CreatorContractCreatedV2' }),
  ]);

  const projectAddresses = [
    ...projectFactoryEvents
      .map(e => decodeProjectCreatedEvent(e))
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .map(d => d.assuranceContract),
    ...lazyGivingEvents
      .map(e => decodeLazyGivingAssuranceContractCreatedEvent(e))
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .map(d => d.assuranceContract),
    ...creatorEvents
      .map(e => decodeCreatorContractCreatedEvent(e))
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .map(d => d.contractAddress),
  ];

  return Array.from(new Set(projectAddresses.map(address => address.toLowerCase())));
}

// ============================================================================
// Project Filtering and Sorting
// ============================================================================

/**
 * Get all projects with optional filtering and sorting.
 *
 * Supports filtering by deadline, threshold, and totalReceived ranges,
 * and sorting by any project field.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param filters - Optional filter criteria (min/max deadline, threshold, totalReceived)
 * @param sortBy - Field to sort by
 * @param sortDirection - Sort direction (default: `'desc'`)
 * @returns Filtered and sorted array of projects with computed funding metrics
 */
export async function getProjectsFiltered(
  machinery: SDKMachinery,
  filters?: ProjectFilterOptions,
  sortBy?: ProjectSortField,
  sortDirection: SortDirection = 'desc'
): Promise<ProjectWithMetrics[]> {
  const allProjects = await getAllProjects(machinery);

  // Add computed metrics
  let projectsWithMetrics: ProjectWithMetrics[] = allProjects.map(p => {
    const threshold = BigInt(p.threshold);
    const totalReceived = BigInt(p.totalReceived);
    const fundingProgress = threshold > 0n
      ? Number(totalReceived * 10000n / threshold) / 10000
      : 0;
    return { ...p, fundingProgress, createdAtBlock: p.blockNumber ?? '' };
  });

  // Apply filters
  if (filters) {
    projectsWithMetrics = projectsWithMetrics.filter(p => {
      const deadline = BigInt(p.deadline);
      const threshold = BigInt(p.threshold);
      const totalReceived = BigInt(p.totalReceived);

      if (filters.minDeadline !== undefined && deadline < filters.minDeadline) return false;
      if (filters.maxDeadline !== undefined && deadline > filters.maxDeadline) return false;
      if (filters.minThreshold !== undefined && threshold < filters.minThreshold) return false;
      if (filters.maxThreshold !== undefined && threshold > filters.maxThreshold) return false;
      if (filters.minTotalReceived !== undefined && totalReceived < filters.minTotalReceived) return false;
      if (filters.maxTotalReceived !== undefined && totalReceived > filters.maxTotalReceived) return false;
      return true;
    });
  }

  // Sort
  if (sortBy) {
    projectsWithMetrics.sort((a, b) => {
      let comparison = 0;
      switch (sortBy) {
        case 'createdAt':
          comparison = (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
            || Number(BigInt(a.createdAtBlock || '0') - BigInt(b.createdAtBlock || '0'));
          break;
        case 'deadline':
          comparison = Number(BigInt(a.deadline) - BigInt(b.deadline));
          break;
        case 'threshold':
          comparison = Number(BigInt(a.threshold) - BigInt(b.threshold));
          break;
        case 'totalReceived':
          comparison = Number(BigInt(a.totalReceived) - BigInt(b.totalReceived));
          break;
        case 'fundingProgress':
          comparison = a.fundingProgress - b.fundingProgress;
          break;
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }

  return projectsWithMetrics;
}

/**
 * Get projects sorted by creation date.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param sortDirection - Sort direction (default: `'desc'`, newest first)
 * @returns Array of projects with metrics, sorted by date
 */
export async function getProjectsByDate(
  machinery: SDKMachinery,
  sortDirection: SortDirection = 'desc'
): Promise<ProjectWithMetrics[]> {
  return getProjectsFiltered(machinery, undefined, 'createdAt', sortDirection);
}

/**
 * Get projects sorted by deadline.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param sortDirection - Sort direction (default: `'asc'`, soonest first)
 * @returns Array of projects with metrics, sorted by deadline
 */
export async function getProjectsByDeadline(
  machinery: SDKMachinery,
  sortDirection: SortDirection = 'asc'
): Promise<ProjectWithMetrics[]> {
  return getProjectsFiltered(machinery, undefined, 'deadline', sortDirection);
}

/**
 * Get projects sorted by funding goal (threshold).
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param sortDirection - Sort direction (default: `'desc'`, highest first)
 * @returns Array of projects with metrics, sorted by threshold
 */
export async function getProjectsByFundingGoal(
  machinery: SDKMachinery,
  sortDirection: SortDirection = 'desc'
): Promise<ProjectWithMetrics[]> {
  return getProjectsFiltered(machinery, undefined, 'threshold', sortDirection);
}

/**
 * Get projects sorted by funding progress ratio.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param sortDirection - Sort direction (default: `'desc'`, most funded first)
 * @returns Array of projects with metrics, sorted by funding progress
 */
export async function getProjectsByFundingProgress(
  machinery: SDKMachinery,
  sortDirection: SortDirection = 'desc'
): Promise<ProjectWithMetrics[]> {
  return getProjectsFiltered(machinery, undefined, 'fundingProgress', sortDirection);
}

/**
 * Get projects sorted by total amount raised.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param sortDirection - Sort direction (default: `'desc'`, highest first)
 * @returns Array of projects with metrics, sorted by totalReceived
 */
export async function getProjectsByAmountRaised(
  machinery: SDKMachinery,
  sortDirection: SortDirection = 'desc'
): Promise<ProjectWithMetrics[]> {
  return getProjectsFiltered(machinery, undefined, 'totalReceived', sortDirection);
}

/**
 * Get the ERC-1155 tokens offered by a project.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param assuranceContractAddress - Address of the project's assurance contract
 * @returns Array of token definitions (ID, supply, price, metadata)
 */
export async function getProjectTokens(
  machinery: SDKMachinery,
  assuranceContractAddress: string
): Promise<ProjectToken[]> {
  const projectEvents = await fetchAndDecodeProjectEvents(machinery, assuranceContractAddress);
  const offeredEvents = projectEvents
    .filter((e): e is { type: 'tokenOffered'; event: Parameters<typeof foldProjectTokens>[0][0] } => e.type === 'tokenOffered')
    .map(e => e.event);
  const fundingCurrency = await readSettlementCurrency(machinery, assuranceContractAddress);
  return foldProjectTokens(offeredEvents, fundingCurrency);
}

/**
 * Get all contributions (purchases) for a project.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param assuranceContractAddress - Address of the project's assurance contract
 * @returns Array of contribution records
 */
export async function getProjectContributions(
  machinery: SDKMachinery,
  assuranceContractAddress: string
): Promise<Contribution[]> {
  const projectEvents = await fetchAndDecodeProjectEvents(machinery, assuranceContractAddress);
  const boughtEvents = projectEvents
    .filter((e): e is { type: 'bought'; event: Parameters<typeof foldContributionsFromEvents>[0][0] } => e.type === 'bought')
    .map(e => e.event);
  const fundingCurrency = await readSettlementCurrency(machinery, assuranceContractAddress);
  return foldContributionsFromEvents(boughtEvents, [], undefined, fundingCurrency).contributions;
}

/**
 * Get assurance-contract addresses of LazyGiving projects created by a wallet.
 *
 * Filters indexed `ProjectFactory.ProjectCreated` by deployer (topic1). Does not
 * walk `eth_getLogs` from block 0.
 */
export async function getUserCreatedProjects(
  machinery: SDKMachinery,
  userAddress: string
): Promise<string[]> {
  const rawEvents = await fetchEvents(machinery, {
    eventName: 'ProjectCreated',
    topic1: padAddressAsTopic(userAddress),
    limit: 10000,
  });
  const addresses = [];
  for (const raw of rawEvents) {
    const decoded = decodeProjectCreatedEvent(raw);
    if (decoded) addresses.push(decoded.assuranceContract.toLowerCase());
  }
  return Array.from(new Set(addresses));
}

/**
 * Get all contributions made by a specific user across all projects.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param userAddress - Ethereum address of the contributor
 * @returns Array of contribution records from all projects
 */
export async function getUserContributions(
  machinery: SDKMachinery,
  userAddress: string
): Promise<Contribution[]> {
  const rawEvents = await fetchAllBoughtEvents(machinery);
  const userLower = userAddress.toLowerCase();
  const boughtEvents = [];
  for (const raw of rawEvents) {
    const d = decodeERC1155BoughtEvent(raw);
    if (d && d.participant.toLowerCase() === userLower) {
      boughtEvents.push(d);
    }
  }
  return foldContributionsFromEvents(boughtEvents, []).contributions;
}

/**
 * Get all refunds (sell-backs) for a project.
 *
 * @param machinery - SDK machinery with event cache configuration
 * @param assuranceContractAddress - Address of the project's assurance contract
 * @returns Array of refund records
 */
export async function getProjectRefunds(
  machinery: SDKMachinery,
  assuranceContractAddress: string
): Promise<Refund[]> {
  const projectEvents = await fetchAndDecodeProjectEvents(machinery, assuranceContractAddress);
  const soldEvents = projectEvents
    .filter((e): e is { type: 'sold'; event: Parameters<typeof foldContributionsFromEvents>[1][0] } => e.type === 'sold')
    .map(e => e.event);
  const fundingCurrency = await readSettlementCurrency(machinery, assuranceContractAddress);
  return foldContributionsFromEvents([], soldEvents, undefined, fundingCurrency).refunds;
}

async function getReimbursementSnapshot(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
) {
  const rawEvents = await fetchLazyGivingProjectEvents(machinery, assuranceContractAddress);
  const poolEvents = decodePoolEvents(rawEvents);
  if (poolEvents.some(e => e.name.startsWith('Pool'))) {
    if (!machinery.publicClient) throw new Error('Pool lifecycle queries require a chain client for current time and immutable claim window');
    const [block, window, currency] = await Promise.all([
      machinery.publicClient.getBlock(),
      machinery.publicClient.readContract({ address: assuranceContractAddress as `0x${string}`, abi: AssuranceContractAbi, functionName: 'unclaimedProceedsWindow', authorizationList: undefined }),
      readSettlementCurrency(machinery, assuranceContractAddress),
    ]);
    return foldReimbursementPools(assuranceContractAddress, poolEvents, currency, block.timestamp, window);
  }
  const events: ReimbursementEvent[] = [];
  for (const raw of rawEvents) {
    if (raw.eventName === 'ERC1155Bought') {
      const event = decodeERC1155BoughtEvent(raw);
      if (event) events.push({ type: 'bought', event });
    } else if (raw.eventName === 'ERC1155Sold') {
      const event = decodeERC1155SoldEvent(raw);
      if (event) events.push({ type: 'sold', event });
    } else if (raw.eventName === 'RetroactiveDonationReceived') {
      const event = decodeRetroactiveDonationReceivedEvent(raw);
      if (event) events.push({ type: 'retroactiveDonation', event });
    } else if (raw.eventName === 'ReimbursementWithdrawn') {
      const event = decodeReimbursementWithdrawnEvent(raw);
      if (event) events.push({ type: 'reimbursementWithdrawn', event });
    } else if (raw.eventName === 'ReimbursementForgone') {
      const event = decodeReimbursementForgoneEvent(raw);
      if (event) events.push({ type: 'reimbursementForgone', event });
    }
  }
  const fundingCurrency = await readSettlementCurrency(machinery, assuranceContractAddress);
  return foldReimbursements(assuranceContractAddress, events, fundingCurrency);
}

/** Get indexed aggregate reimbursement-waterfall state for a project. */
export async function getProjectReimbursementState(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
): Promise<ProjectReimbursementState> {
  return (await getReimbursementSnapshot(machinery, assuranceContractAddress)).project;
}

/**
 * Full reimbursement waterfall snapshot (project totals + per-contributor rows).
 * Prefer this over N+1 getContributorReimbursementState when several scouts are needed.
 */
export async function getProjectReimbursementSnapshot(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
): Promise<{ project: ProjectReimbursementState; contributors: ContributorReimbursementState[] }> {
  return getReimbursementSnapshot(machinery, assuranceContractAddress);
}

/** Get indexed reimbursement state for one contributor. */
export async function getContributorReimbursementState(
  machinery: SDKMachinery,
  assuranceContractAddress: string,
  contributorAddress: string,
): Promise<ContributorReimbursementState> {
  const snapshot = await getReimbursementSnapshot(machinery, assuranceContractAddress);
  return snapshot.contributors.find(({ contributor }) => contributor === contributorAddress.toLowerCase()) ?? {
    projectAddress: assuranceContractAddress,
    contributor: contributorAddress.toLowerCase(),
    currency: snapshot.project.currency,
    earlyContribution: '0',
    futureReimbursementClaim: '0',
    reimbursableAmount: '0',
    withdrawnAmount: '0',
    forgoneAmount: '0',
  };
}
