/**
 * Lift this tick's statement triples into sealed bridges and one bridge set
 * when the mediator named parent causes. No modified boards and no bridge board.
 */

import {
  BRIDGE_KIND,
  BRIDGE_SET_KIND,
  buildBridgeDocument,
  buildBridgeSetDocument,
  type BridgeFields,
  type BridgeSetFields,
  type DisplayableDocument,
} from '@commonality/sdk/displayable-documents';

export { BRIDGE_KIND, BRIDGE_SET_KIND };

export interface ParentCauseRef {
  owner: `0x${string}`;
  slug: string;
  side: 'side_a' | 'side_b';
}

export interface TickTripleCids {
  sideACid: string;
  sideBCid: string;
  commonGroundCid: string;
}

export interface TickBridgePlan {
  slug: string;
  fields: BridgeFields;
}

export interface TickBridgeSetPlan {
  /** Stable handle for the set. */
  setSlug: string;
  bridges: TickBridgePlan[];
  set: BridgeSetFields;
}

const MAX_SLUG_LENGTH = 64;

export function slugifyCluster(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');
  return slug || 'bridge-set';
}

function uniqueSlug(raw: string, used: Set<string>): string {
  const base = slugifyCluster(raw);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n}`;
    const truncated = base.slice(0, Math.max(1, MAX_SLUG_LENGTH - suffix.length)).replace(/-+$/g, '');
    const candidate = slugifyCluster(`${truncated}${suffix}`);
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  throw new Error(`Could not uniquify slug from "${raw}"`);
}

export function planClusterFromTick(args: {
  mediatorName: string;
  mediatorNote: string;
  mediatorAddress: `0x${string}`;
  clusterSlug?: string;
  parentCauses: ParentCauseRef[];
  triples: TickTripleCids[];
}): TickBridgeSetPlan | null {
  if (args.parentCauses.length === 0 || args.triples.length === 0) return null;
  const setSlug = slugifyCluster(args.clusterSlug || args.mediatorName);
  const author = args.mediatorAddress.toLowerCase() as `0x${string}`;
  const sideA = args.parentCauses.find((parent) => parent.side === 'side_a');
  const sideB = args.parentCauses.find((parent) => parent.side === 'side_b');
  if (!sideA || !sideB) return null;

  const leftLabel = sideA.slug;
  const rightLabel = sideB.slug;
  const used = new Set<string>([setSlug]);
  const bridges: TickBridgePlan[] = args.triples.map((triple, index) => {
    const slug = uniqueSlug(args.triples.length === 1 ? `${setSlug}-topic` : `${setSlug}-topic-${index + 1}`, used);
    const fields: BridgeFields = {
      topic: `Topic ${index + 1}`,
      author,
      commonGround: triple.commonGroundCid,
      handle: { owner: author, slug },
      camps: [
        { label: leftLabel, modified: triple.sideACid },
        { label: rightLabel, modified: triple.sideBCid },
      ],
    };
    return { slug, fields };
  });

  return {
    setSlug,
    bridges,
    set: {
      title: args.mediatorName,
      note: args.mediatorNote,
      author,
      camps: [leftLabel, rightLabel],
      bridges: bridges.map((bridge) => ({
        bridgeCid: '',
        campMap: { [leftLabel]: leftLabel, [rightLabel]: rightLabel },
        sourceHandle: bridge.fields.handle,
      })),
    },
  };
}

export function bridgeDocumentFromPlan(plan: TickBridgePlan): DisplayableDocument {
  return buildBridgeDocument(plan.fields);
}

export function bridgeSetDocumentFromPlan(plan: TickBridgeSetPlan, bridgeCids: string[]): DisplayableDocument {
  const fields: BridgeSetFields = {
    ...plan.set,
    bridges: plan.set.bridges.map((inclusion, index) => ({
      ...inclusion,
      bridgeCid: bridgeCids[index] ?? inclusion.bridgeCid,
    })),
  };
  return buildBridgeSetDocument(fields);
}
