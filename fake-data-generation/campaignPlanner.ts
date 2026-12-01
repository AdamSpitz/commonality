import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimateGroupGas, groupCampaignWrites } from './campaignBatching.js';
import { type CampaignActionType, type CampaignImplicationEvidence, type CampaignManifestV1, type CampaignRole, validateCampaignManifest } from './campaignSchema.js';
import { FAKE_DATA_NOTE, bridgeMediatorNote, causeBoardSummary, projectOutcome } from './campaignCopy.js';
import { CAMPAIGN_PROJECT_STORIES, SPOTLIGHT_PROJECTS } from './campaignProjectStories.js';
import { flattenSeedStatements, loadSeedCollections, validateSeedCollection, type SeedCollection } from './seed-content-format.js';
import { isFakeSkill, pickFakeSkills, pickRequiredSkills, workSkillNote } from './skillCatalog.js';

export const CAMPAIGN_PLAN_VERSION = 'commonality-campaign-plan-v1' as const;

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface PlannedStatement {
  id: string;
  causeId: string;
  /** Other boards that reuse this catalog statement. One publication, many boards. */
  alsoOnCauseIds?: string[];
  source: { collectionId: string; groupId: string; statementId: string; fingerprint: string };
  text: string;
  role: string | null;
}

export interface PlannedUser {
  id: string;
  walletSlot: string;
  personaId: string;
  roles: CampaignRole[];
  causeIds: string[];
  inactive: boolean;
  activityWeight: number;
  fundingWeight: number;
  displayName?: string;
  bio?: string;
  interests?: string[];
  favoriteCauseId?: string;
  delegatesTo?: string;
  spotlightOrder?: number;
  /** Catalog skills this person can offer toward a statement they follow. */
  skills: string[];
}

export interface PlannedProject {
  id: string;
  title: string;
  outcome: string;
  causeId: string;
  founderUserId: string;
  statementIds: string[];
  blocker?: string;
  /** Catalog skills this project needs. A request is published from these, not from a funding offer. */
  requiredSkills: string[];
}

export interface PlannedAction {
  id: string;
  sequence: number;
  type: CampaignActionType;
  actorUserId: string | null;
  causeId?: string;
  statementId?: string;
  projectId?: string;
  noteId?: string;
  delegateUserId?: string;
  belief?: 'believe' | 'disbelieve';
  amount?: number;
  funding?: { kind: 'early' | 'retroactive'; tokenId?: 1 | 3; tokenCount?: number; camp?: 'left' | 'right' };
  /** Payment-token notes can be spent. ETH notes stay at 1 wei and are not spent. */
  noteAsset?: 'erc20';
  alignment?: 'supports-described-outcome';
  delegationBasis?: { sharedCauseIds: string[]; reason: 'shared-cause-trusted-role' };
  implication?: { fromStatementId: string; toStatementId: string; evidence: CampaignImplicationEvidence };
  /** Binding key when one cause publishes more than one board. Defaults to causeId. */
  boardId?: string;
  /** Skill tags for a skill pledge or skill request. */
  skills?: string[];
  note?: string;
  /** Project-request slug, unique per author. */
  slug?: string;
  outcome?: string;
  requirements?: string[];
  board?: PlannedCauseBoard;
  bridge?: PlannedBridge;
  dependsOn: string[];
}

/** One roster inside a cause. Bridge topics use five of these, not one combined roster. */
export interface PlannedCauseBoard {
  role: 'plain' | 'natural-left' | 'natural-right' | 'modified-left' | 'modified-right' | 'commonality';
  slug: string;
  title: string;
  summary: string;
  statementIds: string[];
  clusterSlug?: string;
  /** Modified boards cite the natural board they narrow. */
  parentBoardId?: string;
}

export interface PlannedBridge {
  slug: string;
  mediatorName: string;
  mediatorNote: string;
  boardIds: {
    naturalLeft: string;
    naturalRight: string;
    modifiedLeft: string;
    modifiedRight: string;
    commonality: string;
  };
}

export interface CampaignPlan {
  version: typeof CAMPAIGN_PLAN_VERSION;
  campaignId: string;
  deterministicSeed: string;
  manifestFingerprint: string;
  statements: PlannedStatement[];
  users: PlannedUser[];
  projects: PlannedProject[];
  actions: PlannedAction[];
  estimate: {
    writesByType: Record<CampaignActionType, number>;
    totalWrites: number;
    estimatedGasByType: Record<CampaignActionType, number>;
    estimatedTotalGas: number;
    assumptions: { gasUnitsPerWrite: Record<CampaignActionType, number>; paymentTokenBaseUnit: number };
    estimatedPaymentTokenUnits: number;
  };
}

const GAS_UNITS: Record<CampaignActionType, number> = {
  'publish-statement': 4_000_000, 'create-cause': 120_000, 'create-bridge-board': 120_000, 'create-bridge': 120_000, 'set-belief': 120_000,
  'attest-implication': 130_000, 'create-project': 4_500_000, 'attest-alignment': 130_000,
  'fund-project': 400_000, 'deposit-note': 350_000, 'delegate-note': 100_000, 'revoke-delegation': 90_000,
  'spend-delegated-note': 400_000,
  'pledge-work-skill': 1_500_000, 'request-work-skill': 1_500_000, 'publish-project-request': 2_000_000,
};

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sha256(value: string): string { return createHash('sha256').update(value).digest('hex'); }

class Xoshiro128StarStar {
  private readonly state: Uint32Array;
  constructor(seed: string) {
    const bytes = createHash('sha256').update(seed).digest();
    this.state = new Uint32Array(4);
    for (let index = 0; index < 4; index++) this.state[index] = bytes.readUInt32LE(index * 4);
  }
  next(): number {
    const s = this.state;
    const result = Math.imul(((Math.imul(s[1], 5) << 7) | (Math.imul(s[1], 5) >>> 25)) >>> 0, 9) >>> 0;
    const temporary = (s[1] << 9) >>> 0;
    s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= temporary;
    s[3] = ((s[3] << 11) | (s[3] >>> 21)) >>> 0;
    return result / 0x1_0000_0000;
  }
  integer(min: number, max: number): number { return min + Math.floor(this.next() * (max - min + 1)); }
  pick<T>(items: readonly T[]): T { if (items.length === 0) throw new Error('cannot choose from an empty list'); return items[Math.floor(this.next() * items.length)]; }
  weighted<T>(items: readonly T[], weight: (item: T) => number): T {
    const total = items.reduce((sum, item) => sum + weight(item), 0);
    if (total <= 0) throw new Error('weighted choice needs a positive total weight');
    let cursor = this.next() * total;
    for (const item of items) { cursor -= weight(item); if (cursor < 0) return item; }
    return items[items.length - 1];
  }
  shuffle<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index--) { const other = this.integer(0, index); [result[index], result[other]] = [result[other], result[index]]; }
    return result;
  }
}

function statementKey(ref: { collectionId: string; groupId: string; statementId: string }): string {
  return `${ref.collectionId}/${ref.groupId}/${ref.statementId}`;
}

function allocateCount(rule: CampaignManifestV1['actionRules'][number], random: Xoshiro128StarStar): number {
  // Bridge boards are derived from seed roles. Counting them here would consume
  // the deterministic stream and reshuffle every later action.
  if (rule.type === 'create-bridge-board' || rule.type === 'create-bridge') return 0;
  return random.integer(rule.targetCount.min, rule.targetCount.max);
}

const BRIDGE_SIDES = ['natural-left', 'natural-right', 'modified-left', 'modified-right', 'commonality'] as const;

function isBridgeCause(statements: PlannedStatement[]): boolean {
  const roles = new Set(statements.map((statement) => statement.role));
  return BRIDGE_SIDES.every((role) => roles.has(role));
}

function boardSlug(campaignId: string, causeId: string, suffix: string): string {
  const slug = `${campaignId}-${causeId}-${suffix}`;
  if (slug.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(`campaign board slug is not a usable ref name: ${slug}`);
  }
  return slug;
}

function chooseDistinctCauses(manifest: CampaignManifestV1, count: number, random: Xoshiro128StarStar, favoriteCauseId?: string): string[] {
  const remaining = manifest.causes.filter((cause) => cause.id !== favoriteCauseId);
  const chosen: string[] = favoriteCauseId ? [favoriteCauseId] : [];
  while (chosen.length < count) {
    const cause = random.weighted(remaining, (item) => item.membershipWeight);
    chosen.push(cause.id);
    remaining.splice(remaining.indexOf(cause), 1);
  }
  return chosen;
}

function validateImplicationPair(from: PlannedStatement, to: PlannedStatement, evidence: string): void {
  const sameGroup = from.source.collectionId === to.source.collectionId && from.source.groupId === to.source.groupId;
  const bridgeRoles = (from.role === 'modified-left' || from.role === 'modified-right') && to.role === 'commonality';
  // A plain board can still publish a blessed modified that is not one of the five bridge roles.
  const liveModified = evidence === 'live-attester-modified-to-commonality'
    && to.role === 'commonality'
    && (from.role === 'modified-left' || from.role === 'modified-right' || from.source.statementId.startsWith('modified-'));
  // A same-group pair with no bridge role. The allowance exists only after a stored bless of the current text.
  const recordedBless = evidence === 'live-attester-recorded-bless';
  if (!sameGroup || (!bridgeRoles && !liveModified && !recordedBless)) throw new Error(`unsuitable implication ${from.id} -> ${to.id}: pair lacks accepted bridge-role evidence`);
}

function statementsOnCause(statements: PlannedStatement[], causeId: string): PlannedStatement[] {
  return statements.filter((statement) => statement.causeId === causeId || statement.alsoOnCauseIds?.includes(causeId));
}

function usersForCause(users: PlannedUser[], causeId: string): PlannedUser[] {
  return users.filter((user) => user.causeIds.includes(causeId));
}

function chooseCauseAttester(users: PlannedUser[], causeId: string, random: Xoshiro128StarStar): PlannedUser {
  const members = usersForCause(users, causeId);
  const active = members.filter((user) => user.activityWeight > 0);
  const pool = active.length > 0 ? active : members;
  if (pool.length === 0) throw new Error(`no member to attest an implication on ${causeId}`);
  return random.weighted(pool, (user) => Math.max(user.activityWeight, 1) * (user.roles.includes('attester') || user.roles.includes('mediator') ? 8 : 1));
}

function preferredStatements(user: PlannedUser, statements: PlannedStatement[]): PlannedStatement[] {
  const inCauses = statements.filter((statement) => user.causeIds.some((causeId) => statement.causeId === causeId || statement.alsoOnCauseIds?.includes(causeId)));
  if (!user.roles.includes('mediator')) return inCauses.filter((statement) => !statement.role?.startsWith('natural-'));
  return inCauses.filter((statement) => statement.role === null || statement.role === 'commonality' || statement.role.startsWith('modified-'));
}

function fundingAmount(user: PlannedUser, projectIndex: number, random: Xoshiro128StarStar): number {
  const personaScale = Math.max(1, Math.round(user.fundingWeight * 100));
  const projectPopularity = Math.max(1, 6 - (projectIndex % 7));
  return personaScale * projectPopularity * random.integer(1, 3);
}

/** Display name and blurb from statement ids. The published statement text stays on the statement, not the project card. */
function projectCopy(causeTitle: string, selected: PlannedStatement[]): { title: string; outcome: string } {
  const labels = selected.map((statement) => statement.source.statementId.split('-').filter(Boolean).join(' '));
  const listed = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
  return {
    title: `${causeTitle}: ${labels[0]}`,
    outcome: projectOutcome(causeTitle, listed),
  };
}

async function loadCampaignStories(manifest: CampaignManifestV1): Promise<Record<string, { title: string; outcome: string; statementRefs: string[]; blocker: string; requiredSkills?: string[] }[]> | null> {
  if (!manifest.projectStories) return null;
  const sourcePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'campaigns', manifest.projectStories);
  return JSON.parse(await readFile(sourcePath, 'utf8')) as Record<string, { title: string; outcome: string; statementRefs: string[]; blocker: string }[]>;
}

interface BeliefDecisionPerson {
  userId: string;
  name?: string;
  signs?: string[];
  rejects?: string[];
  unsigned?: string[];
  funds?: string[] | string;
}

async function loadBeliefDecisions(manifest: CampaignManifestV1): Promise<BeliefDecisionPerson[]> {
  if (!manifest.beliefDecisions) return [];
  const sourcePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'campaigns', manifest.beliefDecisions);
  const parsed = JSON.parse(await readFile(sourcePath, 'utf8')) as { people?: BeliefDecisionPerson[] };
  return parsed.people ?? [];
}

function causeForSigner(user: PlannedUser, statement: PlannedStatement): string {
  if (user.causeIds.includes(statement.causeId)) return statement.causeId;
  const also = user.causeIds.find((causeId) => statement.alsoOnCauseIds?.includes(causeId));
  if (!also) throw new Error(`${user.id} is not on a board that lists ${statement.source.statementId}`);
  return also;
}

function resolveDecisionStatement(user: PlannedUser, statements: PlannedStatement[], statementId: string): PlannedStatement {
  const visible = statements.filter((statement) => user.causeIds.some((causeId) => statement.causeId === causeId || statement.alsoOnCauseIds?.includes(causeId)));
  const matches = visible.filter((statement) => statement.source.statementId === statementId);
  if (matches.length !== 1) {
    throw new Error(`${user.displayName ?? user.id} decision ${statementId} matches ${matches.length} statements on their boards`);
  }
  return matches[0];
}

export async function buildCampaignPlan(manifest: CampaignManifestV1): Promise<CampaignPlan> {
  validateCampaignManifest(manifest);
  const random = new Xoshiro128StarStar(manifest.campaign.deterministicSeed);
  const collections = await loadSeedCollections();
  if (manifest.sourcePolicy.campaignCollection) {
    const sourcePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'campaigns', manifest.sourcePolicy.campaignCollection);
    const collection = JSON.parse(await readFile(sourcePath, 'utf8')) as SeedCollection;
    validateSeedCollection(collection, sourcePath);
    if (collections.some((accepted) => accepted.id === collection.id)) throw new Error(`campaign collection ${collection.id} collides with accepted seed content`);
    collections.push(collection);
  }
  const records = flattenSeedStatements(collections);
  const recordByKey = new Map(records.map((record) => [statementKey({ collectionId: record.collection.id, groupId: record.group.id, statementId: record.statement.id }), record]));
  const statements: PlannedStatement[] = [];
  const statementByKey = new Map<string, PlannedStatement>();
  const allowReuse = manifest.scale?.allowRepeatedStatementRefs === true;
  for (const cause of manifest.causes) {
    for (const ref of cause.statementRefs) {
      const key = statementKey(ref);
      const existing = statementByKey.get(key);
      if (existing) {
        if (!allowReuse) throw new Error(`statement reference repeated without scale.allowRepeatedStatementRefs: ${key}`);
        existing.alsoOnCauseIds = [...(existing.alsoOnCauseIds ?? []), cause.id];
        continue;
      }
      const record = recordByKey.get(key);
      if (!record || manifest.sourcePolicy.excludeCollections.includes(ref.collectionId)) throw new Error(`missing or excluded statement reference ${key}`);
      const planned: PlannedStatement = {
        id: allowReuse ? `statement-${ref.groupId}-${ref.statementId}` : `statement-${cause.id}-${ref.statementId}`,
        causeId: cause.id,
        source: { ...ref, fingerprint: sha256(stableJson(record.statement)) },
        text: record.statement.text,
        role: record.statement.role ?? null,
      };
      statementByKey.set(key, planned);
      statements.push(planned);
    }
  }
  const storyDriven = await loadCampaignStories(manifest);
  const beliefDecisions = await loadBeliefDecisions(manifest);

  const users: PlannedUser[] = [];
  const profiles = new Map((manifest.userProfiles ?? []).map((profile) => [profile.userId, profile]));
  for (const persona of manifest.personas) for (let index = 0; index < persona.count; index++) {
    const id = `user-${String(users.length + 1).padStart(3, '0')}`;
    const profile = profiles.get(id);
    const causeCount = random.integer(persona.causesPerUser.min, persona.causesPerUser.max);
    const rolledInactive = random.next() < persona.inactivityRate;
    const pinnedCauses = profile?.causeIds;
    const pinnedSkills = profile?.skills?.filter(isFakeSkill);
    users.push({ id, walletSlot: `wallet-${id}`, personaId: persona.id, roles: persona.roles, causeIds: pinnedCauses ?? chooseDistinctCauses(manifest, causeCount, random, profile?.favoriteCauseId), inactive: profile?.spotlightOrder || profile?.delegatesTo ? false : rolledInactive, activityWeight: persona.activityWeight, fundingWeight: persona.fundingWeight, skills: pinnedSkills?.length ? pinnedSkills : pickFakeSkills(manifest.campaign.deterministicSeed, id), ...(profile ? { displayName: profile.displayName, bio: profile.bio, interests: profile.interests, favoriteCauseId: profile.favoriteCauseId, ...(profile.delegatesTo ? { delegatesTo: profile.delegatesTo } : {}), ...(profile.spotlightOrder ? { spotlightOrder: profile.spotlightOrder } : {}) } : {}) });
  }
  const activeUsers = users.filter((user) => !user.inactive && user.activityWeight > 0);
  if (activeUsers.length === 0) throw new Error('campaign has no active users');

  const countByType = Object.fromEntries(manifest.actionRules.map((rule) => [rule.type, allocateCount(rule, random)])) as Record<CampaignActionType, number>;
  countByType['publish-statement'] = statements.length;
  countByType['create-cause'] = manifest.causes.length;
  const projectFounders = activeUsers.filter((user) => user.roles.includes('project-founder') || user.roles.includes('power-user'));
  const attesters = activeUsers.filter((user) => user.roles.includes('attester'));
  const delegates = activeUsers.filter((user) => user.roles.includes('delegate'));
  if (projectFounders.length === 0 || attesters.length === 0 || delegates.length === 0) throw new Error('campaign lacks an active project founder, attester, or delegate');

  const useStories = manifest.campaign.id === 'medium-realistic-v2';
  const projectStories = storyDriven ?? (useStories ? CAMPAIGN_PROJECT_STORIES : null);
  const scheduledStoryCauses = projectStories
    ? manifest.causes.flatMap((cause) => projectStories[cause.id]?.map(() => cause.id) ?? [])
    : [];
  if (projectStories && scheduledStoryCauses.length !== countByType['create-project']) {
    throw new Error('project target must match the curated story count');
  }
  const storyCounts = new Map<string, number>();
  const projects: PlannedProject[] = Array.from({ length: countByType['create-project'] }, (_, index) => {
    const scheduledCause = projectStories ? scheduledStoryCauses[index] : undefined;
    const eligibleFounders = scheduledCause ? projectFounders.filter((user) => user.causeIds.includes(scheduledCause)) : projectFounders;
    const featuredFounders = projectStories && scheduledCause
      ? eligibleFounders.filter((user) => user.favoriteCauseId === scheduledCause)
      : [];
    const founder = random.pick(featuredFounders.length ? featuredFounders : eligibleFounders.length ? eligibleFounders : projectFounders);
    const causeId = scheduledCause ?? random.pick(founder.causeIds);
    const candidates = statementsOnCause(statements, causeId);
    const storyIndex = storyCounts.get(causeId) ?? 0;
    storyCounts.set(causeId, storyIndex + 1);
    const story = projectStories ? projectStories[causeId]?.[storyIndex % projectStories[causeId].length] : undefined;
    if (projectStories && !story) throw new Error(`missing project story for ${causeId}`);
    const selected = story
      ? story.statementRefs.map((ref) => {
        const match = candidates.find((statement) => statement.source.statementId === ref);
        if (!match) throw new Error(`story ${causeId} references missing statement ${ref}`);
        return match;
      })
      : random.shuffle(candidates).slice(0, random.integer(1, Math.min(3, candidates.length)));
    const cause = manifest.causes.find((item) => item.id === causeId)!;
    const copy = story ? { title: story.title, outcome: `${story.outcome} Funding gap: ${story.blocker}. ${FAKE_DATA_NOTE}` } : projectCopy(cause.title, selected);
    const pinnedSkills = story?.requiredSkills?.filter(isFakeSkill);
    return { id: `project-${String(index + 1).padStart(3, '0')}`, title: copy.title, outcome: copy.outcome, causeId, founderUserId: founder.id, statementIds: selected.map((statement) => statement.id), requiredSkills: pinnedSkills?.length ? pinnedSkills : [], ...(story ? { blocker: story.blocker } : {}) };
  });
  for (const project of projects) {
    if (project.requiredSkills.length > 0) continue;
    const offered = users.filter((user) => user.causeIds.includes(project.causeId)).flatMap((user) => user.skills);
    project.requiredSkills = pickRequiredSkills(manifest.campaign.deterministicSeed, project.id, offered);
  }

  const actions: PlannedAction[] = [];
  const add = (action: Omit<PlannedAction, 'id' | 'sequence'>): PlannedAction => { const value = { ...action, id: `action-${String(actions.length + 1).padStart(5, '0')}`, sequence: actions.length + 1 }; actions.push(value); return value; };
  const publishes = new Map(statements.map((statement) => [statement.id, add({ type: 'publish-statement', actorUserId: null, causeId: statement.causeId, statementId: statement.id, dependsOn: [] })]));
  const founders = activeUsers.filter((user) => (user.roles.includes('cause-founder') || user.roles.includes('power-user')) && !user.roles.includes('mediator')).sort((a, b) => a.id.localeCompare(b.id));
  const mediators = activeUsers.filter((user) => user.roles.includes('mediator'));
  if (founders.length === 0 || mediators.length === 0) throw new Error('campaign lacks a natural-board founder or a mediator');
  const causeFounders = activeUsers.filter((user) => user.roles.includes('cause-founder') || user.roles.includes('power-user'));
  const causes = new Map<string, PlannedAction>();
  for (const cause of manifest.causes) {
    const group = statementsOnCause(statements, cause.id);
    const bridgeShaped = isBridgeCause(group);
    const byRole = new Map(group.map((statement) => [statement.role, statement]));
    const interestedFounders = projectStories ? causeFounders.filter((user) => user.favoriteCauseId === cause.id) : [];
    const actor = bridgeShaped ? random.pick(mediators) : random.pick(interestedFounders.length ? interestedFounders : causeFounders);
    // Role-less planks sit beside the shared sentence. Side boards stay one sentence each.
    const bridgePlanks = bridgeShaped ? [byRole.get('commonality')!, ...group.filter((statement) => statement.role === null)] : [];
    const included = bridgeShaped ? bridgePlanks : group;
    const clusterSlug = bridgeShaped ? boardSlug(manifest.campaign.id, cause.id, 'cluster') : undefined;
    const commonalityBoard: PlannedCauseBoard | undefined = bridgeShaped ? {
      role: 'commonality',
      slug: boardSlug(manifest.campaign.id, cause.id, 'bridge'),
      title: cause.title,
      summary: causeBoardSummary(cause.title, 'commonality'),
      statementIds: bridgePlanks.map((statement) => statement.id),
      clusterSlug,
    } : undefined;
    const plainBoard: PlannedCauseBoard | undefined = bridgeShaped ? undefined : {
      role: 'plain',
      slug: `campaign-${manifest.campaign.id}-${cause.id}`,
      title: cause.title,
      summary: causeBoardSummary(cause.title),
      statementIds: group.map((statement) => statement.id),
    };
    causes.set(cause.id, add({
      type: 'create-cause',
      actorUserId: actor.id,
      causeId: cause.id,
      boardId: cause.id,
      ...(commonalityBoard ? { board: commonalityBoard } : { board: plainBoard }),
      dependsOn: included.map((statement) => publishes.get(statement.id)!.id),
    }));
    if (!bridgeShaped) continue;
    const sides = [
      { role: 'natural-left' as const, suffix: 'left', owner: founders[0]!, parent: false },
      { role: 'natural-right' as const, suffix: 'right', owner: founders[1] ?? founders[0]!, parent: false },
      { role: 'modified-left' as const, suffix: 'left-modified', owner: actor, parent: true },
      { role: 'modified-right' as const, suffix: 'right-modified', owner: actor, parent: true },
    ];
    const sideActions = new Map<string, PlannedAction>();
    for (const side of sides) {
      const parentRole = side.role === 'modified-left' ? 'natural-left' : side.role === 'modified-right' ? 'natural-right' : undefined;
      const parentBoardId = parentRole ? `${cause.id}:${parentRole}` : undefined;
      const board: PlannedCauseBoard = {
        role: side.role,
        slug: boardSlug(manifest.campaign.id, cause.id, side.suffix),
        title: cause.title,
        summary: causeBoardSummary(cause.title, side.role),
        statementIds: [byRole.get(side.role)!.id],
        clusterSlug,
        ...(parentBoardId ? { parentBoardId } : {}),
      };
      const boardId = `${cause.id}:${side.role}`;
      sideActions.set(side.role, add({
        type: 'create-bridge-board',
        actorUserId: side.owner.id,
        causeId: cause.id,
        boardId,
        board,
        dependsOn: [
          publishes.get(byRole.get(side.role)!.id)!.id,
          ...(parentRole ? [sideActions.get(parentRole)!.id] : []),
        ],
      }));
    }
    add({
      type: 'create-bridge',
      actorUserId: actor.id,
      causeId: cause.id,
      bridge: {
        slug: clusterSlug!,
        mediatorName: 'Synthetic campaign mediator',
        mediatorNote: bridgeMediatorNote(cause.title, cause.id),
        boardIds: {
          naturalLeft: `${cause.id}:natural-left`,
          naturalRight: `${cause.id}:natural-right`,
          modifiedLeft: `${cause.id}:modified-left`,
          modifiedRight: `${cause.id}:modified-right`,
          commonality: cause.id,
        },
      },
      dependsOn: [causes.get(cause.id)!.id, ...[...sideActions.values()].map((action) => action.id)],
    });
  }

  const latestBelief = new Map<string, PlannedAction>();
  const pinnedBeliefs = new Set<string>();
  const usersById = new Map(users.map((user) => [user.id, user]));
  for (const person of beliefDecisions) {
    const user = usersById.get(person.userId);
    if (!user) throw new Error(`belief decision names unknown user ${person.userId}`);
    const chosen = [
      ...(person.signs ?? []).map((statementId) => ({ statementId, belief: 'believe' as const })),
      ...(person.rejects ?? []).map((statementId) => ({ statementId, belief: 'disbelieve' as const })),
    ];
    for (const choice of chosen) {
      const statement = resolveDecisionStatement(user, statements, choice.statementId);
      const key = `${user.id}/${statement.id}`;
      if (pinnedBeliefs.has(key)) throw new Error(`${user.id} pins ${choice.statementId} more than once`);
      const causeId = causeForSigner(user, statement);
      const action = add({ type: 'set-belief', actorUserId: user.id, causeId, statementId: statement.id, belief: choice.belief, dependsOn: [publishes.get(statement.id)!.id] });
      pinnedBeliefs.add(key);
      latestBelief.set(key, action);
    }
  }
  const reservedBeliefs = new Set(pinnedBeliefs);
  for (const person of beliefDecisions) {
    const user = usersById.get(person.userId);
    if (!user) continue;
    for (const statementId of person.unsigned ?? []) {
      const visible = statements.filter((statement) => user.causeIds.some((causeId) => statement.causeId === causeId || statement.alsoOnCauseIds?.includes(causeId)));
      const matches = visible.filter((statement) => statement.source.statementId === statementId);
      if (matches.length !== 1) continue;
      const key = `${user.id}/${matches[0].id}`;
      if (pinnedBeliefs.has(key)) throw new Error(`${user.id} pins ${statementId} and also leaves it unsigned`);
      reservedBeliefs.add(key);
    }
  }
  if (pinnedBeliefs.size > countByType['set-belief']) {
    throw new Error(`belief decisions pin ${pinnedBeliefs.size} writes, above the set-belief target ${countByType['set-belief']}`);
  }
  const randomBeliefCount = countByType['set-belief'] - pinnedBeliefs.size;
  for (let index = 0; index < randomBeliefCount; index++) {
    const flipPool = [...latestBelief.values()].filter((action) => !reservedBeliefs.has(`${action.actorUserId}/${action.statementId}`));
    const previous = index > Math.floor(randomBeliefCount * 0.92) && flipPool.length > 0 ? random.pick(flipPool) : undefined;
    let actor = previous ? usersById.get(previous.actorUserId!)! : random.weighted(activeUsers, (user) => user.activityWeight);
    let openStatements = preferredStatements(actor, statements).filter((statement) => !reservedBeliefs.has(`${actor.id}/${statement.id}`));
    if (!previous && openStatements.length === 0) {
      const eligible = activeUsers.filter((user) => preferredStatements(user, statements).some((statement) => !reservedBeliefs.has(`${user.id}/${statement.id}`)));
      if (eligible.length === 0) throw new Error('no user has an unpinned statement to sign');
      actor = random.weighted(eligible, (user) => user.activityWeight);
      openStatements = preferredStatements(actor, statements).filter((statement) => !reservedBeliefs.has(`${actor.id}/${statement.id}`));
    }
    const statement = previous ? statements.find((item) => item.id === previous.statementId)! : random.pick(openStatements);
    const beliefActor = users.find((user) => user.id === (previous?.actorUserId ?? actor.id))!;
    const causeId = beliefActor.causeIds.includes(statement.causeId)
      ? statement.causeId
      : beliefActor.causeIds.find((id) => statement.alsoOnCauseIds?.includes(id));
    if (!causeId) throw new Error(`no board for ${beliefActor.id} to sign ${statement.id}`);
    const belief = previous ? (previous.belief === 'believe' ? 'disbelieve' : 'believe') : (random.next() < 0.94 ? 'believe' : 'disbelieve');
    const action = add({ type: 'set-belief', actorUserId: beliefActor.id, causeId, statementId: statement.id, belief, dependsOn: previous ? [publishes.get(statement.id)!.id, previous.id] : [publishes.get(statement.id)!.id] });
    latestBelief.set(`${action.actorUserId}/${statement.id}`, action);
  }
  const implicationPairs = manifest.implicationAllowances
    ? manifest.implicationAllowances.map((allowance) => {
      const from = statementByKey.get(statementKey(allowance.from));
      const to = statementByKey.get(statementKey(allowance.to));
      if (!from || !to) throw new Error(`implication allowance is not on a board: ${statementKey(allowance.from)} -> ${statementKey(allowance.to)}`);
      return { from, to, evidence: allowance.evidence };
    })
    : manifest.causes.flatMap((cause) => {
      const groupStatements = statementsOnCause(statements, cause.id);
      const commonality = groupStatements.find((statement) => statement.role === 'commonality');
      return commonality ? groupStatements.filter((statement) => statement.role === 'modified-left' || statement.role === 'modified-right').map((from) => ({ from, to: commonality, evidence: 'accepted-bridge-role-pair' as const })) : [];
    });
  if (countByType['attest-implication'] > 0 && implicationPairs.length === 0) throw new Error('no suitable accepted implication pairs are available');
  if (manifest.implicationAllowances && countByType['attest-implication'] > implicationPairs.length) {
    throw new Error(`attest-implication target ${countByType['attest-implication']} exceeds ${implicationPairs.length} allowed pairs`);
  }
  for (let index = 0; index < countByType['attest-implication']; index++) {
    const pair = implicationPairs[index % implicationPairs.length]; validateImplicationPair(pair.from, pair.to, pair.evidence);
    add({ type: 'attest-implication', actorUserId: chooseCauseAttester(users, pair.from.causeId, random).id, causeId: pair.from.causeId, implication: { fromStatementId: pair.from.id, toStatementId: pair.to.id, evidence: pair.evidence }, dependsOn: [publishes.get(pair.from.id)!.id, publishes.get(pair.to.id)!.id] });
  }
  const createProjects = new Map(projects.map((project) => [project.id, add({ type: 'create-project', actorUserId: project.founderUserId, causeId: project.causeId, projectId: project.id, dependsOn: [causes.get(project.causeId)!.id] })]));
  const alignments: PlannedAction[] = [];
  for (let index = 0; index < countByType['attest-alignment']; index++) {
    const project = projects[index % projects.length]; const statementId = project.statementIds[index % project.statementIds.length];
    alignments.push(add({ type: 'attest-alignment', actorUserId: chooseCauseAttester(activeUsers, project.causeId, random).id, causeId: project.causeId, projectId: project.id, statementId, alignment: 'supports-described-outcome', dependsOn: [createProjects.get(project.id)!.id, publishes.get(statementId)!.id] }));
  }
  const fundableCount = Math.max(1, Math.floor(projects.length * 0.8));
  const firstByCause = new Map<string, PlannedProject>();
  if (projectStories) for (const project of projects) {
    if (!firstByCause.has(project.causeId)) firstByCause.set(project.causeId, project);
  }
  const firstProjects = [...firstByCause.values()];
  const fundableProjects = projectStories
    ? [...firstProjects, ...projects.filter((project) => !firstProjects.includes(project))].slice(0, fundableCount)
    : projects.slice(0, fundableCount);
  const hobbyCauses = ['music-learning', 'car-repair', 'gluten-free-cooking', 'game-commons'];
  const bridgeProject = useStories ? firstByCause.get('abortion-common-ground') : undefined;
  const bridgeBackers = bridgeProject
    ? activeUsers.filter((user) => user.causeIds.includes(bridgeProject.causeId) && user.fundingWeight > 0 && user.id !== bridgeProject.founderUserId).slice(0, 2)
    : [];
  if (bridgeProject && bridgeBackers.length < 2) throw new Error('v2 bridge project needs two independent camp backers');
  const pinnedPledges = useStories ? users.filter((user) => user.spotlightOrder).flatMap((user) => user.causeIds.map((causeId) => {
    const title = SPOTLIGHT_PROJECTS[user.displayName ?? '']?.[causeId];
    if (!title) throw new Error(`missing spotlight project for ${user.displayName}/${causeId}`);
    const project = projects.find((item) => item.causeId === causeId && item.title === title && item.founderUserId !== user.id);
    if (!project) throw new Error(`spotlight project unavailable for ${user.displayName}/${causeId}: ${title}`);
    return { user, project };
  })) : [];
  let pinnedPledgeCursor = 0;
  const decisionPledges = beliefDecisions.flatMap((person) => (person.funds == null ? [] : Array.isArray(person.funds) ? person.funds : [person.funds]).map((title) => {
    const user = usersById.get(person.userId);
    if (!user || user.inactive) throw new Error(`fund decision names an inactive user ${person.userId}`);
    if (user.fundingWeight <= 0) throw new Error(`fund decision user cannot fund: ${person.userId}`);
    const project = projects.find((item) => item.title === title);
    if (!project) throw new Error(`fund decision project not planned: ${title}`);
    if (!user.causeIds.includes(project.causeId)) throw new Error(`${user.id} is not on the board for ${title}`);
    return { user, project };
  }));
  let decisionPledgeCursor = 0;
  const campBeliefs = bridgeBackers.map((user, index) => {
    const camp = index === 0 ? 'left' : 'right';
    const statement = statements.find((item) => item.causeId === bridgeProject!.causeId && item.role === `natural-${camp}`)!;
    return add({ type: 'set-belief', actorUserId: user.id, causeId: bridgeProject!.causeId, statementId: statement.id, belief: 'believe', dependsOn: [publishes.get(statement.id)!.id] });
  });
  const reimbursement = manifest.reimbursement;
  const retroactiveCount = reimbursement?.retroactiveDonations ?? 0;
  const earlyFundCount = countByType['fund-project'] - retroactiveCount;
  if (reimbursement && (earlyFundCount < reimbursement.earlyPurchases || earlyFundCount < 1)) {
    throw new Error('reimbursement purchases do not fit in the fund-project action count');
  }
  const reimbursementProject = reimbursement ? projects.find((project) => project.title === reimbursement.projectTitle) : undefined;
  if (reimbursement && !reimbursementProject) throw new Error(`reimbursement project not planned: ${reimbursement.projectTitle}`);
  const reimbursementBackers = reimbursementProject
    ? activeUsers.filter((user) => user.causeIds.includes(reimbursementProject.causeId) && user.fundingWeight > 0 && user.id !== reimbursementProject.founderUserId)
    : [];
  if (reimbursement && reimbursementBackers.length < 2) throw new Error('reimbursement project needs two funders who are not the founder');
  const thresholdPurchases: PlannedAction[] = [];
  const reimbursementPurchases: PlannedAction[] = [];
  for (let index = 0; index < earlyFundCount; index++) {
    const featuredCause = useStories ? hobbyCauses[index] : undefined;
    const bridgePurchase = Boolean(bridgeProject && index >= hobbyCauses.length && index < hobbyCauses.length + 20);
    const reimbursementPurchase = Boolean(reimbursementProject && !useStories && index < reimbursement!.earlyPurchases);
    const openDecisionPledges = decisionPledges.filter((pledge) => pledge.project.title !== reimbursement?.projectTitle);
    const decisionPledge = !featuredCause && !bridgePurchase && !reimbursementPurchase && decisionPledgeCursor < openDecisionPledges.length ? openDecisionPledges[decisionPledgeCursor++] : undefined;
    const pinnedPledge = !featuredCause && !bridgePurchase && !reimbursementPurchase && !decisionPledge && pinnedPledgeCursor < pinnedPledges.length ? pinnedPledges[pinnedPledgeCursor++] : undefined;
    const project = decisionPledge ? decisionPledge.project : pinnedPledge ? pinnedPledge.project : bridgePurchase ? bridgeProject! : reimbursementPurchase ? reimbursementProject! : featuredCause ? firstByCause.get(featuredCause)! : random.weighted(fundableProjects, (item) => Math.max(1, fundableProjects.length - (useStories ? fundableProjects.indexOf(item) : projects.indexOf(item))));
    const supporters = activeUsers.filter((user) => user.causeIds.includes(project.causeId) && user.fundingWeight > 0 && (!useStories || user.id !== project.founderUserId));
    const interestedSupporters = featuredCause ? supporters.filter((user) => user.favoriteCauseId === featuredCause && user.id !== project.founderUserId) : [];
    const actor = decisionPledge ? decisionPledge.user : pinnedPledge ? pinnedPledge.user : bridgePurchase ? bridgeBackers[(index - hobbyCauses.length) % 2] : reimbursementPurchase ? reimbursementBackers[index % 2] : random.weighted(interestedSupporters.length ? interestedSupporters : supporters, (user) => user.fundingWeight);
    const alignment = alignments.find((item) => item.projectId === project.id);
    if (!alignment) throw new Error(`impossible fund-project: ${project.id} has no alignment action`);
    const tokenId = bridgePurchase ? 1 : 3;
    const tokenCount = bridgePurchase ? 1 : Math.max(1, Math.min(10, Math.round(fundingAmount(actor, projects.indexOf(project), random) / 100)));
    const action = add({ type: 'fund-project', actorUserId: actor.id, causeId: project.causeId, projectId: project.id,
      amount: reimbursementPurchase ? 10 : useStories ? tokenCount * (tokenId === 1 ? 10 : 1) : fundingAmount(actor, projects.indexOf(project), random),
      ...(useStories || reimbursementPurchase ? { funding: { kind: 'early' as const, tokenId: (reimbursementPurchase ? 1 : tokenId) as 1 | 3, tokenCount: reimbursementPurchase ? 1 : tokenCount, ...(bridgePurchase ? { camp: ((index - hobbyCauses.length) % 2 === 0 ? 'left' : 'right') as 'left' | 'right' } : {}) } } : {}),
      dependsOn: [createProjects.get(project.id)!.id, alignment.id, ...(bridgePurchase ? [campBeliefs[(index - hobbyCauses.length) % 2].id] : [])] });
    if (bridgePurchase) thresholdPurchases.push(action);
    if (reimbursementPurchase) reimbursementPurchases.push(action);
  }
  if (decisionPledgeCursor !== decisionPledges.filter((pledge) => pledge.project.title !== reimbursement?.projectTitle).length) {
    throw new Error('persona fund decisions were not all planned');
  }
  if (pinnedPledgeCursor !== pinnedPledges.length) throw new Error('v2 spotlight profiles did not each pledge on every joined cause');
  if (reimbursement && reimbursementProject) for (let index = 0; index < reimbursement.retroactiveDonations; index++) {
    add({ type: 'fund-project', actorUserId: reimbursementBackers[index % 2].id, causeId: reimbursementProject.causeId, projectId: reimbursementProject.id,
      amount: 25, funding: { kind: 'retroactive' },
      dependsOn: [createProjects.get(reimbursementProject.id)!.id, alignments.find((item) => item.projectId === reimbursementProject.id)!.id, ...reimbursementPurchases.map((purchase) => purchase.id)] });
  }
  if (bridgeProject) for (let index = 0; index < 4; index++) {
    add({ type: 'fund-project', actorUserId: bridgeBackers[index % 2].id, causeId: bridgeProject.causeId, projectId: bridgeProject.id,
      amount: 25, funding: { kind: 'retroactive', camp: index % 2 === 0 ? 'left' : 'right' },
      dependsOn: [createProjects.get(bridgeProject.id)!.id, alignments.find((item) => item.projectId === bridgeProject.id)!.id, ...thresholdPurchases.map((purchase) => purchase.id)] });
  }
  const deposits: PlannedAction[] = [];
  const delegatingDepositors = activeUsers.filter((owner) => delegates.some((delegate) => delegate.id !== owner.id && delegate.causeIds.some((causeId) => owner.causeIds.includes(causeId))));
  if (delegatingDepositors.length === 0) throw new Error('campaign has no users connected to the delegate trust graph');
  const pinnedDelegators = delegatingDepositors.filter((user) => user.delegatesTo);
  for (let index = 0; index < countByType['deposit-note']; index++) {
    const actor = index < pinnedDelegators.length ? pinnedDelegators[index] : random.weighted(delegatingDepositors, (user) => user.activityWeight);
    deposits.push(add({ type: 'deposit-note', actorUserId: actor.id, noteId: `note-${String(index + 1).padStart(4, '0')}`, amount: Math.max(100, Math.round(actor.fundingWeight * 500)) * random.integer(1, 3), dependsOn: [] }));
  }
  const delegations: PlannedAction[] = [];
  for (let index = 0; index < countByType['delegate-note']; index++) {
    const deposit = deposits[index % deposits.length]; const owner = users.find((user) => user.id === deposit.actorUserId)!;
    const candidates = delegates.filter((user) => user.id !== owner.id && user.causeIds.some((causeId) => owner.causeIds.includes(causeId)));
    if (candidates.length === 0) throw new Error(`no cause-aware delegate available for ${owner.id}`);
    const preferred = owner.delegatesTo ? candidates.find((user) => user.id === owner.delegatesTo) : undefined;
    const delegate = preferred ?? random.weighted(candidates, (user) => user.activityWeight * user.causeIds.filter((causeId) => owner.causeIds.includes(causeId)).length);
    const sharedCauseIds = delegate.causeIds.filter((causeId) => owner.causeIds.includes(causeId)).sort();
    delegations.push(add({ type: 'delegate-note', actorUserId: owner.id, noteId: deposit.noteId, delegateUserId: delegate.id, amount: deposit.amount, delegationBasis: { sharedCauseIds, reason: 'shared-cause-trusted-role' }, dependsOn: [deposit.id] }));
  }
  const spend = manifest.delegatedSpend;
  if (spend) {
    const owner = users.find((user) => user.id === spend.ownerUserId);
    const delegate = delegates.find((user) => user.id === spend.delegateUserId);
    const project = projects.find((item) => item.title === spend.projectTitle);
    if (!owner || owner.inactive) throw new Error(`delegatedSpend owner is not an active user: ${spend.ownerUserId}`);
    if (!delegate) throw new Error(`delegatedSpend delegate is not an active delegate: ${spend.delegateUserId}`);
    if (!project) throw new Error(`delegatedSpend project not planned: ${spend.projectTitle}`);
    const sharedCauseIds = delegate.causeIds.filter((causeId) => owner.causeIds.includes(causeId)).sort();
    if (sharedCauseIds.length === 0) throw new Error('delegatedSpend pair shares no cause');
    if (project.founderUserId === delegate.id) throw new Error('delegatedSpend delegate must not be the project founder');
    const deposit = deposits[countByType['delegate-note'] - 1];
    if (!deposit) throw new Error('delegatedSpend needs a delegated deposit');
    deposit.actorUserId = owner.id;
    deposit.noteAsset = 'erc20';
    deposit.amount = 1;
    deposit.funding = { kind: 'early', tokenId: 3, tokenCount: 1 };
    const delegation = delegations[delegations.length - 1];
    if (!delegation || delegation.noteId !== deposit.noteId) throw new Error('delegatedSpend note is not the last delegation');
    delegation.actorUserId = owner.id;
    delegation.delegateUserId = delegate.id;
    delegation.amount = deposit.amount;
    delegation.delegationBasis = { sharedCauseIds, reason: 'shared-cause-trusted-role' };
    const alignment = alignments.find((item) => item.projectId === project.id);
    if (!alignment) throw new Error(`delegatedSpend project has no alignment: ${project.id}`);
    add({
      type: 'spend-delegated-note', actorUserId: delegate.id, causeId: project.causeId, projectId: project.id, noteId: deposit.noteId,
      amount: 1, funding: { kind: 'early', tokenId: 3, tokenCount: 1 },
      dependsOn: [delegation.id, createProjects.get(project.id)!.id, alignment.id],
    });
  }
  for (let index = 0; index < countByType['revoke-delegation']; index++) {
    const delegation = delegations[index % delegations.length];
    if (spend && delegation.noteId === deposits[countByType['delegate-note'] - 1]?.noteId) {
      throw new Error('delegatedSpend note would also be revoked');
    }
    add({ type: 'revoke-delegation', actorUserId: delegation.actorUserId, noteId: delegation.noteId, dependsOn: [delegation.id] });
  }

  const statementsOn = (causeId: string) => statements.filter((statement) => statement.causeId === causeId || statement.alsoOnCauseIds?.includes(causeId));
  for (const user of users) {
    if (user.inactive || user.skills.length === 0) continue;
    const believed = actions.find((action) => action.type === 'set-belief' && action.belief === 'believe' && action.actorUserId === user.id && user.causeIds.includes(action.causeId ?? ''));
    const statement = believed?.statementId
      ? statements.find((item) => item.id === believed.statementId)
      : statementsOn(user.causeIds[0] ?? '')[0];
    if (!statement) continue;
    const publish = publishes.get(statement.id);
    if (!publish) continue;
    add({
      type: 'pledge-work-skill',
      actorUserId: user.id,
      causeId: statement.causeId,
      statementId: statement.id,
      skills: user.skills,
      note: workSkillNote('pledge', user.skills),
      dependsOn: believed ? [publish.id, believed.id] : [publish.id],
    });
  }
  for (const project of projects) {
    const statementId = project.statementIds[0];
    const publish = statementId ? publishes.get(statementId) : undefined;
    const created = createProjects.get(project.id);
    if (!statementId || !publish || !created || project.requiredSkills.length === 0) continue;
    add({
      type: 'request-work-skill',
      actorUserId: project.founderUserId,
      causeId: project.causeId,
      statementId,
      projectId: project.id,
      skills: project.requiredSkills,
      note: workSkillNote('request', project.requiredSkills),
      dependsOn: [publish.id, created.id],
    });
  }
  const requestedCauses = new Set<string>();
  for (const user of users) {
    if (user.inactive) continue;
    const believed = actions.find((action) => action.type === 'set-belief' && action.belief === 'believe' && action.actorUserId === user.id && user.causeIds.includes(action.causeId ?? ''));
    const statement = believed?.statementId
      ? statements.find((item) => item.id === believed.statementId)
      : statementsOn(user.causeIds[0] ?? '')[0];
    if (!statement || requestedCauses.has(statement.causeId)) continue;
    const publish = publishes.get(statement.id);
    if (!publish) continue;
    requestedCauses.add(statement.causeId);
    const slug = `want-${statement.causeId}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    add({
      type: 'publish-project-request',
      actorUserId: user.id,
      causeId: statement.causeId,
      statementId: statement.id,
      slug,
      outcome: `A project that would make this true: ${statement.text.slice(0, 160)}`,
      requirements: ['A named provider', 'A public result', 'No party branding'],
      dependsOn: believed ? [publish.id, believed.id] : [publish.id],
    });
  }

  validatePlannedActions(manifest, statements, users, projects, actions);
  const writesByType = Object.fromEntries(manifest.actionRules.map((rule) => [rule.type, actions.filter((action) => action.type === rule.type).length])) as Record<CampaignActionType, number>;
  writesByType['pledge-work-skill'] = actions.filter((action) => action.type === 'pledge-work-skill').length;
  writesByType['request-work-skill'] = actions.filter((action) => action.type === 'request-work-skill').length;
  writesByType['publish-project-request'] = actions.filter((action) => action.type === 'publish-project-request').length;
  const estimatedGasByType = Object.fromEntries(manifest.actionRules.map((rule) => [rule.type, 0])) as Record<CampaignActionType, number>;
  estimatedGasByType['pledge-work-skill'] ??= 0;
  estimatedGasByType['request-work-skill'] ??= 0;
  estimatedGasByType['publish-project-request'] ??= 0;
  for (const group of groupCampaignWrites(actions)) estimatedGasByType[group[0].type] += Number(estimateGroupGas(group));
  const estimatedPaymentTokenUnits = actions.filter((action) => action.type === 'fund-project').reduce((sum, action) => sum + (action.amount ?? 0), 0);
  return { version: CAMPAIGN_PLAN_VERSION, campaignId: manifest.campaign.id, deterministicSeed: manifest.campaign.deterministicSeed, manifestFingerprint: sha256(stableJson(manifest)), statements, users, projects, actions, estimate: { writesByType, totalWrites: actions.length, estimatedGasByType, estimatedTotalGas: Object.values(estimatedGasByType).reduce((sum, value) => sum + value, 0), assumptions: { gasUnitsPerWrite: GAS_UNITS, paymentTokenBaseUnit: 100 }, estimatedPaymentTokenUnits } };
}

export function validatePlannedActions(manifest: CampaignManifestV1, statements: PlannedStatement[], users: PlannedUser[], projects: PlannedProject[], actions: PlannedAction[]): void {
  const actionById = new Map(actions.map((action) => [action.id, action]));
  const statementIds = new Set(statements.map((item) => item.id)); const userIds = new Set(users.map((item) => item.id)); const projectIds = new Set(projects.map((item) => item.id));
  if (statementIds.size !== statements.length) throw new Error('planned statement IDs must be unique');
  if (actionById.size !== actions.length) throw new Error('planned action IDs must be unique');
  for (const action of actions) {
    if (action.actorUserId !== null && !userIds.has(action.actorUserId)) throw new Error(`${action.id} has missing actor ${action.actorUserId}`);
    if (action.statementId && !statementIds.has(action.statementId)) throw new Error(`${action.id} has missing statement ${action.statementId}`);
    if (action.projectId && !projectIds.has(action.projectId)) throw new Error(`${action.id} has missing project ${action.projectId}`);
    for (const dependencyId of action.dependsOn) { const dependency = actionById.get(dependencyId); if (!dependency || dependency.sequence >= action.sequence) throw new Error(`${action.id} has impossible dependency ${dependencyId}`); }
    const workSkill = action.type === 'pledge-work-skill' || action.type === 'request-work-skill';
    const projectRequest = action.type === 'publish-project-request';
    if (projectRequest) {
      if (!action.statementId || !action.slug || !action.outcome || !action.requirements?.length) throw new Error(`${action.id} is missing a statement, slug, outcome, or requirements`);
    } else if (workSkill) {
      if (!action.statementId || !action.skills?.length || !action.note) throw new Error(`${action.id} is missing a statement, skills, or note`);
      if (action.skills.some((skill) => !isFakeSkill(skill))) throw new Error(`${action.id} has a skill outside the catalog`);
      if (action.type === 'request-work-skill' && !action.projectId) throw new Error(`${action.id} is missing a project`);
    } else {
      const rule = manifest.actionRules.find((item) => item.type === action.type)!;
      for (const prerequisite of rule.prerequisites) if (!action.dependsOn.some((id) => actionById.get(id)?.type === prerequisite)) throw new Error(`${action.id} is missing ${prerequisite} prerequisite`);
    }
    const actor = action.actorUserId ? users.find((user) => user.id === action.actorUserId) : undefined;
    if (action.causeId && actor && ['set-belief', 'fund-project'].includes(action.type) && !actor.causeIds.includes(action.causeId)) throw new Error(`${action.id} actor is outside cause ${action.causeId}`);
    if (action.type === 'set-belief' && !action.belief) throw new Error(`${action.id} is missing belief value`);
    if (action.type === 'fund-project' && (!action.amount || action.amount <= 0)) throw new Error(`${action.id} is missing positive funding amount`);
    if (action.type === 'fund-project' && action.funding?.kind === 'early' &&
      (!action.funding.tokenId || !action.funding.tokenCount || action.amount !== action.funding.tokenCount * (action.funding.tokenId === 1 ? 10 : 1))) {
      throw new Error(`${action.id} funding receipt price does not match amount`);
    }
    if (action.type === 'fund-project' && action.funding?.kind === 'retroactive' &&
      !action.dependsOn.some((id) => actionById.get(id)?.type === 'fund-project')) throw new Error(`${action.id} has no earlier funding dependency`);
    if (action.type === 'attest-alignment' && action.alignment !== 'supports-described-outcome') throw new Error(`${action.id} lacks project outcome alignment evidence`);
    if (action.type === 'delegate-note' && (!action.delegationBasis || action.delegationBasis.sharedCauseIds.length === 0)) throw new Error(`${action.id} lacks a shared-cause delegation basis`);
  }
  for (const rule of manifest.actionRules) { const count = actions.filter((action) => action.type === rule.type).length; if (count < rule.targetCount.min || count > rule.targetCount.max) throw new Error(`${rule.type} planned count ${count} is outside target ${rule.targetCount.min}-${rule.targetCount.max}`); }
  if (users.some((user) => {
    const persona = manifest.personas.find((item) => item.id === user.personaId);
    return !persona || user.causeIds.length < persona.causesPerUser.min || user.causeIds.length > persona.causesPerUser.max;
  })) throw new Error('user cause assignment is outside persona bounds');
  if (new Set(users.map((user) => user.walletSlot)).size !== users.length) throw new Error('planned wallet slots must be unique');
}

export async function loadCampaignPlan(manifest: CampaignManifestV1, outputDirectory: string): Promise<CampaignPlan> {
  const readJson = async (relativePath: string): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(path.join(outputDirectory, relativePath), 'utf8')) as Record<string, unknown>;
  const statementCatalog = await readJson(manifest.artifactLayout.statementCatalog);
  const assignments = await readJson(manifest.artifactLayout.assignments);
  const actionPlan = await readJson(manifest.artifactLayout.actionPlan);
  const plan: CampaignPlan = {
    version: CAMPAIGN_PLAN_VERSION,
    campaignId: manifest.campaign.id,
    deterministicSeed: manifest.campaign.deterministicSeed,
    manifestFingerprint: String(actionPlan.manifestFingerprint),
    statements: statementCatalog.statements as CampaignPlan['statements'],
    users: assignments.users as CampaignPlan['users'],
    projects: assignments.projects as CampaignPlan['projects'],
    actions: actionPlan.actions as CampaignPlan['actions'],
    estimate: actionPlan.estimate as CampaignPlan['estimate'],
  };
  if (plan.campaignId !== actionPlan.campaignId) throw new Error('action-plan campaign ID does not match the manifest');
  validatePlannedActions(manifest, plan.statements, plan.users, plan.projects, plan.actions);
  return plan;
}

export async function writePlanArtifacts(manifest: CampaignManifestV1, plan: CampaignPlan, outputDirectory: string): Promise<void> {
  const writeJson = async (relativePath: string, value: JsonValue | object): Promise<void> => { const target = path.join(outputDirectory, relativePath); await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, `${JSON.stringify(value, null, 2)}\n`); };
  await writeJson(manifest.artifactLayout.manifest, manifest);
  await writeJson(manifest.artifactLayout.statementCatalog, { version: plan.version, campaignId: plan.campaignId, statements: plan.statements });
  await writeJson(manifest.artifactLayout.assignments, { version: plan.version, campaignId: plan.campaignId, users: plan.users, projects: plan.projects });
  await writeJson(manifest.artifactLayout.walletAddresses, { version: plan.version, campaignId: plan.campaignId, wallets: plan.users.map(({ id, walletSlot }) => ({ userId: id, walletSlot, address: null, status: 'unprovisioned' })) });
  await writeJson(manifest.artifactLayout.actionPlan, { version: plan.version, campaignId: plan.campaignId, manifestFingerprint: plan.manifestFingerprint, actions: plan.actions, estimate: plan.estimate });
}

async function main(): Promise<void> {
  const directory = path.dirname(fileURLToPath(import.meta.url));
  const manifestPath = process.argv[2] ?? path.join(directory, 'campaigns/medium-realistic-v2.json');
  const outputDirectory = process.argv[3] ?? path.join(directory, 'output/campaigns/medium-realistic-v2');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as CampaignManifestV1;
  const plan = await buildCampaignPlan(manifest); await writePlanArtifacts(manifest, plan, outputDirectory);
  console.log(`Planned ${plan.users.length} users, ${plan.statements.length} statements, ${plan.projects.length} projects, and ${plan.estimate.totalWrites} writes.`);
  console.log(`Estimated gas: ${plan.estimate.estimatedTotalGas}; payment-token units: ${plan.estimate.estimatedPaymentTokenUnits}.`);
  console.log(`Wrote planning artifacts to ${outputDirectory}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
