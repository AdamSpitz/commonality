/**
 * A sealed one-topic bridge. Anything that includes it pins this version.
 * A mutable owner+slug handle, when present, is how "a newer version exists"
 * is detected. The handle is recorded so readers can follow it; the statements
 * inside the bridge never move.
 */

import {
  createDisplayableDocument,
  publishedDataCidForDocument,
  type DisplayableDocument,
} from './displayable-document.js';
import { validateSlug } from './cause-roster.js';

export function isEthereumAddress(value: string): value is `0x${string}` {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

export const BRIDGE_KIND = 'causestarter.bridge' as const;
export const BRIDGE_SCHEMA_VERSION = 1 as const;

export interface NaturalSource {
  owner: `0x${string}`;
  slug: string;
  rosterCid: string;
}

export interface BridgeCamp {
  label: string;
  /** Statement this camp already signs, when there is one. */
  natural?: string;
  modified: string;
  naturalSource?: NaturalSource;
  /** Author claims the modified wording still implies the natural one. */
  modifiedImpliesNatural?: boolean;
}

export interface BridgeHandle {
  owner: `0x${string}`;
  slug: string;
}

export interface BridgeFields {
  topic: string;
  camps: BridgeCamp[];
  commonGround: string;
  author: `0x${string}`;
  /** Optional published handle. Not a "latest board" pointer for statements. */
  handle?: BridgeHandle;
}

export interface NeededLink {
  fromCid: string;
  toCid: string;
  role: 'modified-to-common' | 'natural-to-modified' | 'modified-to-natural';
}

const MAX_TOPIC = 160;
const MAX_LABEL = 80;

export function normalizeStatementCid(value: string): string {
  return value.trim();
}

function parseNaturalSource(value: unknown): NaturalSource | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const owner = typeof record.owner === 'string' ? record.owner.trim() : '';
  const slug = typeof record.slug === 'string' ? record.slug.trim() : '';
  const rosterCid = typeof record.rosterCid === 'string' ? record.rosterCid.trim() : '';
  if (!isEthereumAddress(owner) || validateSlug(slug) || !rosterCid) return undefined;
  return { owner: owner.toLowerCase() as `0x${string}`, slug, rosterCid };
}

export function parseBridgeCamp(value: unknown): BridgeCamp | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const label = typeof record.label === 'string' ? record.label.trim() : '';
  const modified = typeof record.modified === 'string' ? normalizeStatementCid(record.modified) : '';
  if (!label || !modified) return null;
  const naturalRaw = typeof record.natural === 'string' ? normalizeStatementCid(record.natural) : '';
  const camp: BridgeCamp = { label: label.slice(0, MAX_LABEL), modified };
  if (naturalRaw) camp.natural = naturalRaw;
  const source = parseNaturalSource(record.naturalSource);
  if (source) camp.naturalSource = source;
  if (record.modifiedImpliesNatural === true) camp.modifiedImpliesNatural = true;
  return camp;
}

export function parseBridgeHandle(value: unknown): BridgeHandle | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const owner = typeof record.owner === 'string' ? record.owner.trim() : '';
  const slug = typeof record.slug === 'string' ? record.slug.trim() : '';
  if (!isEthereumAddress(owner) || validateSlug(slug)) return undefined;
  return { owner: owner.toLowerCase() as `0x${string}`, slug };
}

export function validateBridgeFields(fields: BridgeFields): string | null {
  if (!fields.topic.trim()) return 'Name the topic. A bridge is one topic, not a package.';
  if (!isEthereumAddress(fields.author)) return 'Bridge author must be a 0x-prefixed Ethereum address.';
  if (!normalizeStatementCid(fields.commonGround)) return 'Pin the common-ground statement.';
  if (fields.camps.length === 0) return 'A bridge needs at least one camp.';
  const labels = new Set<string>();
  for (const camp of fields.camps) {
    const label = camp.label.trim();
    if (!label) return 'Every camp needs a label.';
    if (labels.has(label)) return `Camp “${label}” is listed twice.`;
    labels.add(label);
    if (!normalizeStatementCid(camp.modified)) return `Pin a modified statement for “${label}”.`;
    if (camp.naturalSource) {
      if (!isEthereumAddress(camp.naturalSource.owner) || validateSlug(camp.naturalSource.slug)) {
        return `Natural source for “${label}” must be a published board (owner + slug).`;
      }
      if (!camp.naturalSource.rosterCid.trim()) {
        return `Natural source for “${label}” must pin the board version it was taken from.`;
      }
    }
  }
  if (fields.handle) {
    if (!isEthereumAddress(fields.handle.owner) || validateSlug(fields.handle.slug)) {
      return 'A bridge handle must be an owner and a slug.';
    }
  }
  return null;
}

/** Implication and nudge links this bridge records. The attester decides which implications hold. */
export function linksABridgeNeeds(fields: BridgeFields): NeededLink[] {
  const common = normalizeStatementCid(fields.commonGround);
  const links: NeededLink[] = [];
  for (const camp of fields.camps) {
    const modified = normalizeStatementCid(camp.modified);
    if (modified && common && modified !== common) {
      links.push({ fromCid: modified, toCid: common, role: 'modified-to-common' });
    }
    const natural = camp.natural ? normalizeStatementCid(camp.natural) : '';
    if (natural && modified && natural !== modified) {
      links.push({ fromCid: natural, toCid: modified, role: 'natural-to-modified' });
      if (camp.modifiedImpliesNatural) {
        links.push({ fromCid: modified, toCid: natural, role: 'modified-to-natural' });
      }
    }
  }
  return links;
}

export function renderBridgeContent(fields: BridgeFields): string {
  const lines = [
    `# Bridge`,
    '',
    `Topic: ${fields.topic.trim()}`,
    `Author: ${fields.author}`,
    `Common ground: ${normalizeStatementCid(fields.commonGround)}`,
    '',
    '## Camps',
  ];
  for (const camp of fields.camps) {
    lines.push(`- ${camp.label}: modified ${camp.modified}`);
    if (camp.natural) lines.push(`  natural ${camp.natural}`);
    if (camp.naturalSource) {
      lines.push(`  from ${camp.naturalSource.owner}/${camp.naturalSource.slug}@${camp.naturalSource.rosterCid}`);
    }
  }
  return lines.join('\n');
}

export function buildBridgeDocument(fields: BridgeFields): DisplayableDocument {
  const problem = validateBridgeFields(fields);
  if (problem) throw new Error(problem);
  const camps = fields.camps.map((camp) => {
    const next: BridgeCamp = {
      label: camp.label.trim().slice(0, MAX_LABEL),
      modified: normalizeStatementCid(camp.modified),
    };
    if (camp.natural) next.natural = normalizeStatementCid(camp.natural);
    if (camp.naturalSource) {
      next.naturalSource = {
        owner: camp.naturalSource.owner.toLowerCase() as `0x${string}`,
        slug: camp.naturalSource.slug,
        rosterCid: camp.naturalSource.rosterCid.trim(),
      };
    }
    if (camp.modifiedImpliesNatural) next.modifiedImpliesNatural = true;
    return next;
  });
  const extras: Record<string, unknown> = {
    kind: BRIDGE_KIND,
    version: BRIDGE_SCHEMA_VERSION,
    topic: fields.topic.trim().slice(0, MAX_TOPIC),
    camps,
    commonGround: normalizeStatementCid(fields.commonGround),
    author: fields.author.toLowerCase(),
  };
  if (fields.handle) {
    extras.handle = {
      owner: fields.handle.owner.toLowerCase(),
      slug: fields.handle.slug,
    };
  }
  return createDisplayableDocument({
    format: 'markdown-restricted',
    content: renderBridgeContent({ ...fields, camps, author: fields.author.toLowerCase() as `0x${string}` }),
    extras,
  });
}

export function previewBridgeCid(fields: BridgeFields): string {
  return publishedDataCidForDocument(buildBridgeDocument(fields));
}

export function parseBridgeDocument(doc: DisplayableDocument): BridgeFields | null {
  const extras = doc.extras;
  if (!extras || typeof extras !== 'object') return null;
  if (extras.kind !== BRIDGE_KIND) return null;
  if (extras.version !== BRIDGE_SCHEMA_VERSION) return null;
  const topic = typeof extras.topic === 'string' ? extras.topic : '';
  const author = typeof extras.author === 'string' ? extras.author : '';
  const commonGround = typeof extras.commonGround === 'string' ? extras.commonGround : '';
  if (!topic.trim() || !isEthereumAddress(author) || !commonGround.trim()) return null;
  const camps = Array.isArray(extras.camps)
    ? extras.camps.map(parseBridgeCamp).filter((camp): camp is BridgeCamp => Boolean(camp))
    : [];
  if (camps.length === 0) return null;
  const fields: BridgeFields = {
    topic,
    camps,
    commonGround: commonGround.trim(),
    author: author.toLowerCase() as `0x${string}`,
  };
  const handle = parseBridgeHandle(extras.handle);
  if (handle) fields.handle = handle;
  if (validateBridgeFields(fields)) return null;
  return fields;
}
