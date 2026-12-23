/**
 * A sealed grid of bridges. Columns are bridge versions. Rows are camps
 * defined once for the set. Including someone else's bridge does not make
 * them an author of the set.
 */

import {
  createDisplayableDocument,
  publishedDataCidForDocument,
  type DisplayableDocument,
} from './displayable-document.js';
import { validateSlug } from './cause-roster.js';
import {
  isEthereumAddress,
  type BridgeFields,
  type BridgeHandle,
  parseBridgeHandle,
} from './bridge.js';

export const BRIDGE_SET_KIND = 'causestarter.bridge-set' as const;
export const BRIDGE_SET_SCHEMA_VERSION = 1 as const;
export const NOT_IN_THIS_SET = 'not-in-this-set' as const;

export interface BridgeInclusion {
  bridgeCid: string;
  /** Bridge camp label → set camp label, or {@link NOT_IN_THIS_SET}. */
  campMap: Record<string, string>;
  /** Handle the mediator pasted, when the bridge document itself has none. */
  sourceHandle?: BridgeHandle;
}

export interface BridgeSetFields {
  title: string;
  note: string;
  author: `0x${string}`;
  camps: string[];
  bridges: BridgeInclusion[];
}

const MAX_TITLE = 160;
const MAX_NOTE = 2000;
const MAX_LABEL = 80;

export function normalizeCampLabel(value: string): string {
  return value.trim().slice(0, MAX_LABEL);
}

export function validateBridgeSetFields(fields: BridgeSetFields): string | null {
  if (!fields.title.trim()) return 'Name the bridge set. Authorship has to be loud.';
  if (!isEthereumAddress(fields.author)) return 'Bridge set author must be a 0x-prefixed Ethereum address.';
  if (fields.camps.length === 0) return 'Name the camps for this set.';
  const camps = new Set<string>();
  for (const camp of fields.camps) {
    const label = normalizeCampLabel(camp);
    if (!label) return 'Every set camp needs a label.';
    if (camps.has(label)) return `Set camp “${label}” is listed twice.`;
    camps.add(label);
  }
  if (fields.bridges.length === 0) return 'Add at least one bridge column.';
  const seen = new Set<string>();
  for (const inclusion of fields.bridges) {
    const cid = inclusion.bridgeCid.trim();
    if (!cid) return 'Every column must pin a bridge version.';
    if (seen.has(cid)) return 'A bridge may appear in a set only once.';
    seen.add(cid);
    for (const [from, to] of Object.entries(inclusion.campMap)) {
      if (!from.trim()) return 'A camp mapping needs the bridge’s camp label.';
      if (to !== NOT_IN_THIS_SET && !camps.has(to)) {
        return `“${to}” is not a camp in this set.`;
      }
    }
    if (inclusion.sourceHandle) {
      if (!isEthereumAddress(inclusion.sourceHandle.owner) || validateSlug(inclusion.sourceHandle.slug)) {
        return 'A pasted bridge link must be an owner and a slug.';
      }
    }
  }
  return null;
}

/** Reject a mapping that does not cover the bridge, or that stacks two camps in one cell. */
export function validateInclusionAgainstBridge(
  inclusion: BridgeInclusion,
  bridge: BridgeFields,
  setCamps: string[],
): string | null {
  const allowed = new Set(setCamps.map(normalizeCampLabel));
  const used = new Set<string>();
  const labels = new Set(bridge.camps.map((camp) => camp.label));
  for (const label of labels) {
    const target = inclusion.campMap[label];
    if (!target) return `Map “${label}” on “${bridge.topic}”, or mark it not in this set.`;
    if (target === NOT_IN_THIS_SET) continue;
    if (!allowed.has(target)) return `“${target}” is not a camp in this set.`;
    if (used.has(target)) return `Two camps on “${bridge.topic}” map to “${target}”.`;
    used.add(target);
  }
  for (const key of Object.keys(inclusion.campMap)) {
    if (!labels.has(key)) return `“${bridge.topic}” has no camp “${key}”.`;
  }
  return null;
}

export function renderBridgeSetContent(fields: BridgeSetFields): string {
  const lines = [
    `# Bridge set`,
    '',
    fields.title.trim(),
    `Author: ${fields.author}`,
  ];
  if (fields.note.trim()) lines.push('', fields.note.trim());
  lines.push('', '## Camps');
  for (const camp of fields.camps) lines.push(`- ${normalizeCampLabel(camp)}`);
  lines.push('', '## Bridges');
  for (const inclusion of fields.bridges) {
    lines.push(`- ${inclusion.bridgeCid.trim()}`);
    for (const [from, to] of Object.entries(inclusion.campMap)) {
      lines.push(`  ${from} → ${to}`);
    }
  }
  return lines.join('\n');
}

function normalizeInclusion(inclusion: BridgeInclusion): BridgeInclusion {
  const campMap: Record<string, string> = {};
  for (const [from, to] of Object.entries(inclusion.campMap)) {
    const key = from.trim();
    if (!key) continue;
    campMap[key] = to === NOT_IN_THIS_SET ? NOT_IN_THIS_SET : normalizeCampLabel(to);
  }
  const next: BridgeInclusion = {
    bridgeCid: inclusion.bridgeCid.trim(),
    campMap,
  };
  if (inclusion.sourceHandle) {
    next.sourceHandle = {
      owner: inclusion.sourceHandle.owner.toLowerCase() as `0x${string}`,
      slug: inclusion.sourceHandle.slug,
    };
  }
  return next;
}

export function buildBridgeSetDocument(fields: BridgeSetFields): DisplayableDocument {
  const normalized: BridgeSetFields = {
    title: fields.title.trim().slice(0, MAX_TITLE),
    note: fields.note.trim().slice(0, MAX_NOTE),
    author: fields.author.toLowerCase() as `0x${string}`,
    camps: fields.camps.map(normalizeCampLabel).filter(Boolean),
    bridges: fields.bridges.map(normalizeInclusion),
  };
  const problem = validateBridgeSetFields(normalized);
  if (problem) throw new Error(problem);
  return createDisplayableDocument({
    format: 'markdown-restricted',
    content: renderBridgeSetContent(normalized),
    extras: {
      kind: BRIDGE_SET_KIND,
      version: BRIDGE_SET_SCHEMA_VERSION,
      ...normalized,
    },
  });
}

export function previewBridgeSetCid(fields: BridgeSetFields): string {
  return publishedDataCidForDocument(buildBridgeSetDocument(fields));
}

export function parseBridgeSetDocument(doc: DisplayableDocument): BridgeSetFields | null {
  const extras = doc.extras;
  if (!extras || typeof extras !== 'object') return null;
  if (extras.kind !== BRIDGE_SET_KIND) return null;
  if (extras.version !== BRIDGE_SET_SCHEMA_VERSION) return null;
  const title = typeof extras.title === 'string' ? extras.title : '';
  const note = typeof extras.note === 'string' ? extras.note : '';
  const author = typeof extras.author === 'string' ? extras.author : '';
  if (!title.trim() || !isEthereumAddress(author)) return null;
  const camps = Array.isArray(extras.camps)
    ? extras.camps.filter((camp): camp is string => typeof camp === 'string').map(normalizeCampLabel).filter(Boolean)
    : [];
  const bridges: BridgeInclusion[] = [];
  if (Array.isArray(extras.bridges)) {
    for (const item of extras.bridges) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const bridgeCid = typeof record.bridgeCid === 'string' ? record.bridgeCid.trim() : '';
      if (!bridgeCid) continue;
      const campMap: Record<string, string> = {};
      if (record.campMap && typeof record.campMap === 'object') {
        for (const [from, to] of Object.entries(record.campMap as Record<string, unknown>)) {
          if (typeof to === 'string' && from.trim()) campMap[from.trim()] = to.trim();
        }
      }
      const inclusion: BridgeInclusion = { bridgeCid, campMap };
      const sourceHandle = parseBridgeHandle(record.sourceHandle);
      if (sourceHandle) inclusion.sourceHandle = sourceHandle;
      bridges.push(inclusion);
    }
  }
  const fields: BridgeSetFields = {
    title,
    note,
    author: author.toLowerCase() as `0x${string}`,
    camps,
    bridges,
  };
  if (validateBridgeSetFields(fields)) return null;
  return fields;
}

export interface BridgeSetCell {
  camp: string;
  empty: boolean;
  bridgeCampLabel?: string;
  naturalCid?: string;
  modifiedCid?: string;
  naturalSourceRosterCid?: string;
  naturalBoardLatestCid?: string | null;
  naturalStale: boolean;
}

export interface BridgeSetColumn {
  bridgeCid: string;
  topic: string;
  author: `0x${string}`;
  commonGround: string;
  handle?: BridgeHandle;
  latestBridgeCid?: string | null;
  newerBridge: boolean;
  missing: boolean;
  cells: BridgeSetCell[];
}

export interface BridgeSetProjection {
  title: string;
  note: string;
  author: `0x${string}`;
  camps: string[];
  columns: BridgeSetColumn[];
}

export function projectBridgeSet(args: {
  set: BridgeSetFields;
  bridgesByCid: ReadonlyMap<string, BridgeFields | null>;
  latestBridgeCid?: (handle: BridgeHandle) => string | null | undefined;
  latestRosterCid?: (owner: string, slug: string) => string | null | undefined;
}): BridgeSetProjection {
  const { set, bridgesByCid, latestBridgeCid, latestRosterCid } = args;
  const columns: BridgeSetColumn[] = set.bridges.map((inclusion) => {
    const bridge = bridgesByCid.get(inclusion.bridgeCid) ?? null;
    if (!bridge) {
      return {
        bridgeCid: inclusion.bridgeCid,
        topic: 'Missing bridge',
        author: set.author,
        commonGround: '',
        missing: true,
        newerBridge: false,
        cells: set.camps.map((camp) => ({ camp, empty: true, naturalStale: false })),
      };
    }
    const handle = bridge.handle ?? inclusion.sourceHandle;
    const latest = handle && latestBridgeCid ? latestBridgeCid(handle) : undefined;
    const newerBridge = Boolean(latest && latest !== inclusion.bridgeCid);
    const bySetCamp = new Map<string, { label: string; natural?: string; modified: string; rosterCid?: string; owner?: string; slug?: string }>();
    for (const camp of bridge.camps) {
      const target = inclusion.campMap[camp.label];
      if (!target || target === NOT_IN_THIS_SET) continue;
      bySetCamp.set(target, {
        label: camp.label,
        natural: camp.natural,
        modified: camp.modified,
        rosterCid: camp.naturalSource?.rosterCid,
        owner: camp.naturalSource?.owner,
        slug: camp.naturalSource?.slug,
      });
    }
    return {
      bridgeCid: inclusion.bridgeCid,
      topic: bridge.topic,
      author: bridge.author,
      commonGround: bridge.commonGround,
      handle,
      latestBridgeCid: latest,
      newerBridge,
      missing: false,
      cells: set.camps.map((camp) => {
        const hit = bySetCamp.get(camp);
        if (!hit) return { camp, empty: true, naturalStale: false };
        const latestRoster = hit.owner && hit.slug && latestRosterCid
          ? latestRosterCid(hit.owner, hit.slug)
          : undefined;
        const naturalStale = Boolean(hit.rosterCid && latestRoster && latestRoster !== hit.rosterCid);
        return {
          camp,
          empty: false,
          bridgeCampLabel: hit.label,
          naturalCid: hit.natural,
          modifiedCid: hit.modified,
          naturalSourceRosterCid: hit.rosterCid,
          naturalBoardLatestCid: latestRoster,
          naturalStale,
        };
      }),
    };
  });
  return {
    title: set.title,
    note: set.note,
    author: set.author,
    camps: [...set.camps],
    columns,
  };
}

/** One-column projection for a bridge that is not inside a set. */
export function projectSingleBridge(
  fields: BridgeFields,
  loadedCid: string,
  latest?: { bridgeCid?: string | null; rosterCid?: (owner: string, slug: string) => string | null | undefined },
): BridgeSetProjection {
  const camps = fields.camps.map((camp) => camp.label);
  const set: BridgeSetFields = {
    title: fields.topic,
    note: '',
    author: fields.author,
    camps,
    bridges: [{
      bridgeCid: loadedCid,
      campMap: Object.fromEntries(camps.map((label) => [label, label])),
      sourceHandle: fields.handle,
    }],
  };
  return projectBridgeSet({
    set,
    bridgesByCid: new Map([[loadedCid, fields]]),
    latestRosterCid: latest?.rosterCid,
    latestBridgeCid: () => latest?.bridgeCid,
  });
}
