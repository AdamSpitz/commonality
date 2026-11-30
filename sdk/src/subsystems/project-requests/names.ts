/** Mutable-ref prefixes for project requests. The colon cannot appear in a cause slug. */
export const PROJECT_REQUEST_REF_PREFIX = 'pr:';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function assertProjectRequestSlug(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  if (!SLUG.test(normalized) || normalized.length > 48) {
    throw new Error('Use a short slug of lowercase letters, numbers, and hyphens.');
  }
  return normalized;
}

export function requestRefName(slug: string): string {
  return `pr:req:${assertProjectRequestSlug(slug)}`;
}

export function offerRefName(slug: string): string {
  return `pr:offer:${assertProjectRequestSlug(slug)}`;
}

export function responseRefName(slug: string): string {
  return `pr:resp:${assertProjectRequestSlug(slug)}`;
}

export function acceptanceRefName(responseOwner: string, responseSlug: string): string {
  return `pr:accept:${responseOwner.toLowerCase()}:${assertProjectRequestSlug(responseSlug)}`;
}

export function decisionRefName(
  offerOwner: string,
  offerSlug: string,
  responseOwner: string,
  responseSlug: string,
): string {
  return `pr:decide:${offerOwner.toLowerCase()}:${assertProjectRequestSlug(offerSlug)}:${responseOwner.toLowerCase()}:${assertProjectRequestSlug(responseSlug)}`;
}

export function contributionLinkRefName(slug: string): string {
  return `pr:link:${assertProjectRequestSlug(slug)}`;
}

export type ProjectRequestRefKind = 'request' | 'offer' | 'response' | 'acceptance' | 'decision' | 'contribution-link';

export function classifyProjectRequestRefName(name: string): ProjectRequestRefKind | null {
  if (name.startsWith('pr:req:')) return 'request';
  if (name.startsWith('pr:offer:')) return 'offer';
  if (name.startsWith('pr:resp:')) return 'response';
  if (name.startsWith('pr:accept:')) return 'acceptance';
  if (name.startsWith('pr:decide:')) return 'decision';
  if (name.startsWith('pr:link:')) return 'contribution-link';
  return null;
}
