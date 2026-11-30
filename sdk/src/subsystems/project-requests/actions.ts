import type { Abi } from 'viem';
import type { WriteClients } from '../../utils/ethereum.js';
import { toCanonicalJson } from '../displayable-documents/displayable-document.js';
import { updateRef } from '../mutable-refs/actions.js';
import { publishData } from '../published-data/actions.js';
import type { PublishedDataCid } from '../published-data/id.js';
import {
  buildContributionLinkDocument,
  buildProviderAcceptanceDocument,
  buildFundingDecisionDocument,
  buildFundingOfferDocument,
  buildProjectRequestDocument,
  buildProjectResponseDocument,
  cidForProjectRequestDocument,
  type AcceptanceBody,
  type ContributionLinkBody,
  type DecisionBody,
  type OfferBody,
  type RequestBody,
  type ResponseBody,
} from './documents.js';
import {
  acceptanceRefName,
  contributionLinkRefName,
  decisionRefName,
  offerRefName,
  requestRefName,
  responseRefName,
} from './names.js';

export interface ProjectRequestContracts {
  publishedData: { address: `0x${string}`; abi: Abi };
  mutableRefUpdater: { address: `0x${string}`; abi: Abi };
}

async function publishPointer(
  clients: WriteClients,
  contracts: ProjectRequestContracts,
  document: ReturnType<typeof buildProjectRequestDocument>,
  refName: string,
): Promise<PublishedDataCid> {
  const bytes = new TextEncoder().encode(toCanonicalJson(document));
  const publication = await publishData(clients, contracts.publishedData, bytes);
  const cid = cidForProjectRequestDocument(document);
  if (publication.cid !== cid) {
    throw new Error('Published bytes did not match the work-record document.');
  }
  try {
    await updateRef(clients, contracts.mutableRefUpdater, refName, cid);
  } catch (error) {
    throw new Error(`Published ${cid}, but the mutable pointer was not updated.`, { cause: error });
  }
  return cid;
}

export function publishProjectRequest(clients: WriteClients, contracts: ProjectRequestContracts, body: RequestBody): Promise<PublishedDataCid> {
  return publishPointer(clients, contracts, buildProjectRequestDocument(body), requestRefName(body.slug));
}

export function publishFundingOffer(clients: WriteClients, contracts: ProjectRequestContracts, body: OfferBody): Promise<PublishedDataCid> {
  return publishPointer(clients, contracts, buildFundingOfferDocument(body), offerRefName(body.slug));
}

export function publishProjectResponse(clients: WriteClients, contracts: ProjectRequestContracts, body: ResponseBody): Promise<PublishedDataCid> {
  return publishPointer(clients, contracts, buildProjectResponseDocument(body), responseRefName(body.slug));
}

export function publishProviderAcceptance(clients: WriteClients, contracts: ProjectRequestContracts, body: AcceptanceBody): Promise<PublishedDataCid> {
  return publishPointer(clients, contracts, buildProviderAcceptanceDocument(body), acceptanceRefName(body.responseOwner, body.responseSlug));
}

export function publishFundingDecision(clients: WriteClients, contracts: ProjectRequestContracts, body: DecisionBody): Promise<PublishedDataCid> {
  return publishPointer(clients, contracts, buildFundingDecisionDocument(body), decisionRefName(body.offerOwner, body.offerSlug, body.responseOwner, body.responseSlug));
}

export function publishContributionLink(clients: WriteClients, contracts: ProjectRequestContracts, body: ContributionLinkBody): Promise<PublishedDataCid> {
  return publishPointer(clients, contracts, buildContributionLinkDocument(body), contributionLinkRefName(body.slug));
}
