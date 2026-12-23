import assert from 'node:assert';
import {
  BRIDGE_KIND,
  BRIDGE_SET_KIND,
  bridgeDocumentFromPlan,
  bridgeSetDocumentFromPlan,
  planClusterFromTick,
  slugifyCluster,
} from '../src/clusterFromTick.js';

const parentA = {
  owner: '0x1111111111111111111111111111111111111111' as const,
  slug: 'natural-left',
  side: 'side_a' as const,
};
const parentB = {
  owner: '0x2222222222222222222222222222222222222222' as const,
  slug: 'natural-right',
  side: 'side_b' as const,
};

describe('planClusterFromTick', () => {
  it('returns null without parent causes (CSM stays statement-level)', () => {
    assert.strictEqual(planClusterFromTick({
      mediatorName: 'Ada',
      mediatorNote: '',
      mediatorAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      parentCauses: [],
      triples: [{ sideACid: 'a', sideBCid: 'b', commonGroundCid: 'c' }],
    }), null);
  });

  it('seals one bridge per triple and a set, with no modified boards', () => {
    const plan = planClusterFromTick({
      mediatorName: 'Ada Mediator',
      mediatorNote: 'Tick set',
      mediatorAddress: '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa',
      clusterSlug: 'housing-bridge',
      parentCauses: [parentA, parentB],
      triples: [{ sideACid: 'bafymoda', sideBCid: 'bafymodb', commonGroundCid: 'bafycommon' }],
    });
    assert.ok(plan);
    assert.strictEqual(plan.setSlug, 'housing-bridge');
    assert.strictEqual(plan.bridges.length, 1);
    assert.strictEqual(plan.set.author, '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.deepStrictEqual(plan.bridges[0]?.fields.camps.map((camp) => camp.modified), ['bafymoda', 'bafymodb']);
    assert.strictEqual(plan.bridges[0]?.fields.commonGround, 'bafycommon');
    const bridgeDoc = bridgeDocumentFromPlan(plan.bridges[0]!);
    assert.strictEqual((bridgeDoc.extras as { kind: string }).kind, BRIDGE_KIND);
    const setDoc = bridgeSetDocumentFromPlan(plan, ['bafybridge']);
    assert.strictEqual((setDoc.extras as { kind: string }).kind, BRIDGE_SET_KIND);
    assert.strictEqual((setDoc.extras as { bridges: { bridgeCid: string }[] }).bridges[0]?.bridgeCid, 'bafybridge');
  });

  it('slugifyCluster does not leave a trailing hyphen after 64-char truncation', () => {
    const slug = slugifyCluster(`${'a'.repeat(60)}-modified`);
    assert.ok(!slug.endsWith('-'));
    assert.ok(slug.length <= 64);
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it('uniquifies bridge slugs when two long parent slugs would collide', () => {
    const longA = 'x'.repeat(64);
    const longB = 'x'.repeat(63) + 'y';
    const plan = planClusterFromTick({
      mediatorName: 'Ada Mediator',
      mediatorNote: '',
      mediatorAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      clusterSlug: 'c',
      parentCauses: [
        { ...parentA, slug: longA },
        { ...parentB, slug: longB },
      ],
      triples: [
        { sideACid: 'a', sideBCid: 'b', commonGroundCid: 'c' },
        { sideACid: 'd', sideBCid: 'e', commonGroundCid: 'f' },
      ],
    });
    assert.ok(plan);
    const slugs = [plan.setSlug, ...plan.bridges.map((bridge) => bridge.slug)];
    assert.strictEqual(new Set(slugs).size, slugs.length);
    for (const slug of slugs) {
      assert.ok(!slug.endsWith('-'));
      assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });
});
