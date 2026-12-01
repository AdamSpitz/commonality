import {
  createDisplayableDocument,
  publishedDataCidForDocument,
  type DisplayableDocument,
} from '../displayable-documents/displayable-document.js';
import type { PublishedDataCid } from '../published-data/index.js';
import { assertProjectRequestSlug } from './names.js';

export const PROJECT_REQUEST_SCHEMA = 1 as const;

export type ProjectRequestRecordKind =
  | 'commonality.project-request'
  | 'commonality.funding-offer'
  | 'commonality.project-response'
  | 'commonality.provider-acceptance'
  | 'commonality.funding-decision'
  | 'commonality.contribution-link';

export interface RequestBody {
  slug: string;
  outcome: string;
  requirements: string[];
  participationLimits: string[];
  statementCids: string[];
  contextNote: string;
  responseDeadline: string | null;
  previousCid: string | null;
}

export interface OfferBody {
  slug: string;
  requestVersionCid: string;
  amount: string;
  token: string;
  chainId: number;
  expiry: string;
  approvalAuthority: 'offer-author';
  conditions: string;
  backingNoteId: string | null;
  status: 'open' | 'withdrawn';
  previousCid: string | null;
}

export interface ResponseBody {
  slug: string;
  requestVersionCid: string;
  chainId: number;
  projectAddress: string;
  providerAddress: string;
  workItemIds: string[];
  scope: string;
  exceptions: string;
  capacity: string;
  previousCid: string | null;
}

export interface AcceptanceBody {
  responseOwner: string;
  responseSlug: string;
  responseVersionCid: string;
  capacity: string;
  previousCid: string | null;
}

export interface DecisionBody {
  offerOwner: string;
  offerSlug: string;
  responseOwner: string;
  responseSlug: string;
  offerVersionCid: string;
  responseVersionCid: string;
  outcome: 'approve' | 'decline';
  explanation: string;
  previousCid: string | null;
}

export interface ContributionLinkBody {
  slug: string;
  offerVersionCid: string;
  responseVersionCid: string;
  chainId: number;
  projectAddress: string;
  txHash: string;
  amount: string;
  token: string;
  refundTxHash: string | null;
  previousCid: string | null;
}

export type ProjectRequestRecordBody =
  | { kind: 'commonality.project-request'; body: RequestBody }
  | { kind: 'commonality.funding-offer'; body: OfferBody }
  | { kind: 'commonality.project-response'; body: ResponseBody }
  | { kind: 'commonality.provider-acceptance'; body: AcceptanceBody }
  | { kind: 'commonality.funding-decision'; body: DecisionBody }
  | { kind: 'commonality.contribution-link'; body: ContributionLinkBody };

function lines(title: string, rows: Array<[string, string]>): string {
  const body = rows.filter(([, value]) => value.trim().length > 0).map(([label, value]) => `${label}: ${value}`);
  return [`# ${title}`, ...body].join('\n');
}

function extras(kind: ProjectRequestRecordKind, fields: Record<string, unknown>): Record<string, unknown> {
  return { kind, schemaVersion: PROJECT_REQUEST_SCHEMA, ...fields };
}

function cleanList(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function requireText(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${label} is required.`);
  return trimmed;
}

function requireAmount(value: string): string {
  if (!/^[0-9]+$/.test(value) || BigInt(value) === 0n) throw new Error('Amount must be a positive integer in token base units.');
  return value;
}

function requireAddress(value: string, label: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) throw new Error(`${label} must be an address.`);
  return value.toLowerCase();
}

function requireHash(value: string, label: string): string {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${label} must be a transaction hash.`);
  return value.toLowerCase();
}

function requireChainId(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Chain id must be a positive integer.');
  return value;
}

export function buildProjectRequestDocument(input: RequestBody): DisplayableDocument {
  const body: RequestBody = {
    ...input,
    slug: assertProjectRequestSlug(input.slug),
    outcome: requireText(input.outcome, 'Outcome'),
    requirements: cleanList(input.requirements),
    participationLimits: cleanList(input.participationLimits),
    statementCids: cleanList(input.statementCids),
    contextNote: input.contextNote.trim(),
    responseDeadline: input.responseDeadline?.trim() || null,
    previousCid: input.previousCid,
  };
  return createDisplayableDocument({
    format: 'text/plain',
    content: lines('Project request', [
      ['Outcome', body.outcome],
      ['Requirements', body.requirements.join('; ')],
      ['Participation limits', body.participationLimits.join('; ')],
      ['Context', body.contextNote],
      ['Response deadline', body.responseDeadline ?? ''],
    ]),
    references: body.statementCids.map((cid) => ({ cid, label: 'statement' })),
    extras: extras('commonality.project-request', { ...body }),
  });
}

export function buildFundingOfferDocument(input: OfferBody): DisplayableDocument {
  const body: OfferBody = {
    ...input,
    slug: assertProjectRequestSlug(input.slug),
    amount: requireAmount(input.amount),
    chainId: requireChainId(input.chainId),
    token: requireAddress(input.token, 'Token'),
    requestVersionCid: requireText(input.requestVersionCid, 'Request version'),
    expiry: requireText(input.expiry, 'Expiry'),
    conditions: input.conditions.trim(),
    backingNoteId: input.backingNoteId?.trim() || null,
    approvalAuthority: 'offer-author',
  };
  if (!Number.isFinite(Date.parse(body.expiry))) throw new Error('Expiry must be a valid date.');
  return createDisplayableDocument({
    format: 'text/plain',
    content: lines('Funding offer', [
      ['Request version', body.requestVersionCid],
      ['Amount', `${body.amount} of ${body.token} on chain ${body.chainId}`],
      ['Expiry', body.expiry],
      ['Approval', 'The offer author still decides whether a response is acceptable.'],
      ['Conditions', body.conditions],
      ['Backing note', body.backingNoteId ?? 'none'],
      ['Status', body.status],
    ]),
    extras: extras('commonality.funding-offer', { ...body }),
  });
}

export function buildProjectResponseDocument(input: ResponseBody): DisplayableDocument {
  const body: ResponseBody = {
    ...input,
    slug: assertProjectRequestSlug(input.slug),
    chainId: requireChainId(input.chainId),
    requestVersionCid: requireText(input.requestVersionCid, 'Request version'),
    projectAddress: requireAddress(input.projectAddress, 'Project'),
    providerAddress: requireAddress(input.providerAddress, 'Provider'),
    workItemIds: cleanList(input.workItemIds),
    scope: requireText(input.scope, 'Scope'),
    exceptions: input.exceptions.trim(),
    capacity: input.capacity.trim(),
  };
  if (body.workItemIds.length === 0) throw new Error('Name at least one work item.');
  return createDisplayableDocument({
    format: 'text/plain',
    content: lines('Response to a project request', [
      ['Request version', body.requestVersionCid],
      ['Project', body.projectAddress],
      ['Provider', body.providerAddress],
      ['Work items', body.workItemIds.join(', ')],
      ['Scope', body.scope],
      ['Exceptions', body.exceptions],
      ['Capacity', body.capacity],
    ]),
    extras: extras('commonality.project-response', { ...body }),
  });
}

export function buildProviderAcceptanceDocument(input: AcceptanceBody): DisplayableDocument {
  const body: AcceptanceBody = {
    ...input,
    responseSlug: assertProjectRequestSlug(input.responseSlug),
    responseOwner: requireAddress(input.responseOwner, 'Response author'),
    responseVersionCid: requireText(input.responseVersionCid, 'Response version'),
    capacity: requireText(input.capacity, 'Capacity'),
  };
  return createDisplayableDocument({
    format: 'text/plain',
    content: lines('Provider acceptance', [
      ['Response version', body.responseVersionCid],
      ['Capacity', body.capacity],
      ['Undertaking', 'The provider accepts the named response and request version. This is not proof the work is done.'],
    ]),
    extras: extras('commonality.provider-acceptance', { ...body }),
  });
}

export function buildFundingDecisionDocument(input: DecisionBody): DisplayableDocument {
  const body: DecisionBody = {
    ...input,
    offerSlug: assertProjectRequestSlug(input.offerSlug),
    responseSlug: assertProjectRequestSlug(input.responseSlug),
    offerOwner: requireAddress(input.offerOwner, 'Offer author'),
    responseOwner: requireAddress(input.responseOwner, 'Response author'),
    offerVersionCid: requireText(input.offerVersionCid, 'Offer version'),
    responseVersionCid: requireText(input.responseVersionCid, 'Response version'),
    explanation: input.explanation.trim(),
  };
  return createDisplayableDocument({
    format: 'text/plain',
    content: lines(body.outcome === 'approve' ? 'Offer approval' : 'Offer decline', [
      ['Offer version', body.offerVersionCid],
      ['Response version', body.responseVersionCid],
      ['Decision', body.outcome],
      ['Explanation', body.explanation],
      ['Limit', 'Approval is not a payment. Decline is not a delivery judgment.'],
    ]),
    extras: extras('commonality.funding-decision', { ...body }),
  });
}

export function buildContributionLinkDocument(input: ContributionLinkBody): DisplayableDocument {
  const body: ContributionLinkBody = {
    ...input,
    slug: assertProjectRequestSlug(input.slug),
    chainId: requireChainId(input.chainId),
    offerVersionCid: requireText(input.offerVersionCid, 'Offer version'),
    responseVersionCid: requireText(input.responseVersionCid, 'Response version'),
    projectAddress: requireAddress(input.projectAddress, 'Project'),
    txHash: requireHash(input.txHash, 'Contribution'),
    amount: requireAmount(input.amount),
    token: requireAddress(input.token, 'Token'),
    refundTxHash: input.refundTxHash ? requireHash(input.refundTxHash, 'Refund') : null,
  };
  return createDisplayableDocument({
    format: 'text/plain',
    content: lines('Contribution linked to an offer', [
      ['Offer version', body.offerVersionCid],
      ['Response version', body.responseVersionCid],
      ['Project', body.projectAddress],
      ['Contribution', body.txHash],
      ['Amount', body.amount],
      ['Refund', body.refundTxHash ?? 'none'],
    ]),
    extras: extras('commonality.contribution-link', { ...body }),
  });
}

export function cidForProjectRequestDocument(document: DisplayableDocument): PublishedDataCid {
  return publishedDataCidForDocument(document);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  return typeof record[key] === 'string' ? record[key] as string : null;
}

function stringList(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function parseProjectRequestRecord(document: DisplayableDocument): ProjectRequestRecordBody | null {
  const record = asRecord(document.extras);
  if (!record || record.schemaVersion !== PROJECT_REQUEST_SCHEMA || typeof record.kind !== 'string') return null;
  const kind = record.kind as ProjectRequestRecordKind;
  if (kind === 'commonality.project-request') {
    const outcome = stringField(record, 'outcome');
    const slug = stringField(record, 'slug');
    if (!outcome || !slug) return null;
    return {
      kind,
      body: {
        slug,
        outcome,
        requirements: stringList(record, 'requirements'),
        participationLimits: stringList(record, 'participationLimits'),
        statementCids: stringList(record, 'statementCids'),
        contextNote: stringField(record, 'contextNote') ?? '',
        responseDeadline: stringField(record, 'responseDeadline'),
        previousCid: stringField(record, 'previousCid'),
      },
    };
  }
  if (kind === 'commonality.funding-offer') {
    const slug = stringField(record, 'slug');
    const requestVersionCid = stringField(record, 'requestVersionCid');
    const amount = stringField(record, 'amount');
    const token = stringField(record, 'token');
    const expiry = stringField(record, 'expiry');
    const status = stringField(record, 'status');
    if (!slug || !requestVersionCid || !amount || !token || !expiry) return null;
    if (!/^[0-9]+$/.test(amount) || BigInt(amount) === 0n) return null;
    if (!Number.isSafeInteger(record.chainId) || (record.chainId as number) <= 0) return null;
    if (!/^0x[0-9a-fA-F]{40}$/.test(token)) return null;
    if (status !== 'open' && status !== 'withdrawn') return null;
    if (record.approvalAuthority !== 'offer-author') return null;
    return {
      kind,
      body: {
        slug,
        requestVersionCid,
        amount,
        token,
        chainId: typeof record.chainId === 'number' ? record.chainId : 0,
        expiry,
        approvalAuthority: 'offer-author',
        conditions: stringField(record, 'conditions') ?? '',
        backingNoteId: stringField(record, 'backingNoteId'),
        status,
        previousCid: stringField(record, 'previousCid'),
      },
    };
  }
  if (kind === 'commonality.project-response') {
    const slug = stringField(record, 'slug');
    const requestVersionCid = stringField(record, 'requestVersionCid');
    const projectAddress = stringField(record, 'projectAddress');
    const providerAddress = stringField(record, 'providerAddress');
    const scope = stringField(record, 'scope');
    if (!slug || !requestVersionCid || !projectAddress || !providerAddress || !scope) return null;
    return {
      kind,
      body: {
        slug,
        requestVersionCid,
        chainId: typeof record.chainId === 'number' ? record.chainId : 0,
        projectAddress,
        providerAddress,
        workItemIds: stringList(record, 'workItemIds'),
        scope,
        exceptions: stringField(record, 'exceptions') ?? '',
        capacity: stringField(record, 'capacity') ?? '',
        previousCid: stringField(record, 'previousCid'),
      },
    };
  }
  if (kind === 'commonality.provider-acceptance') {
    const responseOwner = stringField(record, 'responseOwner');
    const responseSlug = stringField(record, 'responseSlug');
    const responseVersionCid = stringField(record, 'responseVersionCid');
    const capacity = stringField(record, 'capacity');
    if (!responseOwner || !responseSlug || !responseVersionCid || !capacity) return null;
    return {
      kind,
      body: {
        responseOwner,
        responseSlug,
        responseVersionCid,
        capacity,
        previousCid: stringField(record, 'previousCid'),
      },
    };
  }
  if (kind === 'commonality.funding-decision') {
    const outcome = stringField(record, 'outcome');
    if (outcome !== 'approve' && outcome !== 'decline') return null;
    const offerOwner = stringField(record, 'offerOwner');
    const offerSlug = stringField(record, 'offerSlug');
    const responseOwner = stringField(record, 'responseOwner');
    const responseSlug = stringField(record, 'responseSlug');
    const offerVersionCid = stringField(record, 'offerVersionCid');
    const responseVersionCid = stringField(record, 'responseVersionCid');
    if (!offerOwner || !offerSlug || !responseOwner || !responseSlug || !offerVersionCid || !responseVersionCid) return null;
    return {
      kind,
      body: {
        offerOwner,
        offerSlug,
        responseOwner,
        responseSlug,
        offerVersionCid,
        responseVersionCid,
        outcome,
        explanation: stringField(record, 'explanation') ?? '',
        previousCid: stringField(record, 'previousCid'),
      },
    };
  }
  if (kind === 'commonality.contribution-link') {
    const slug = stringField(record, 'slug');
    const txHash = stringField(record, 'txHash');
    const amount = stringField(record, 'amount');
    const token = stringField(record, 'token');
    const offerVersionCid = stringField(record, 'offerVersionCid');
    const responseVersionCid = stringField(record, 'responseVersionCid');
    const projectAddress = stringField(record, 'projectAddress');
    if (!slug || !txHash || !amount || !token || !offerVersionCid || !responseVersionCid || !projectAddress) return null;
    if (!/^[0-9]+$/.test(amount) || BigInt(amount) === 0n) return null;
    if (!Number.isSafeInteger(record.chainId) || (record.chainId as number) <= 0) return null;
    return {
      kind,
      body: {
        slug,
        offerVersionCid,
        responseVersionCid,
        chainId: typeof record.chainId === 'number' ? record.chainId : 0,
        projectAddress,
        txHash,
        amount,
        token,
        refundTxHash: stringField(record, 'refundTxHash'),
        previousCid: stringField(record, 'previousCid'),
      },
    };
  }
  return null;
}
