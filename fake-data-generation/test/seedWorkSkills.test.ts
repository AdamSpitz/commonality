import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVolunteerDiscoveryDocument } from '@commonality/sdk/volunteer-discovery';
import { loadTinyClusterDefs } from '../seedTinyCluster.js';
import {
  TINY_WORK_SKILL_POSTS,
  documentForWorkSkillPost,
  tinyStatementCidMap,
} from '../seedWorkSkills.js';

test('tiny work-skill posts name statements their persona already signs', () => {
  const personas = loadTinyClusterDefs().flatMap((cluster) => cluster.personas);
  const cids = tinyStatementCidMap();
  assert.ok(TINY_WORK_SKILL_POSTS.length >= 6);
  const kinds = new Set(TINY_WORK_SKILL_POSTS.map((post) => post.kind));
  assert.deepEqual([...kinds].sort(), ['pledge', 'request']);
  assert.ok(TINY_WORK_SKILL_POSTS.some((post) => post.accountIndex === 0));

  for (const post of TINY_WORK_SKILL_POSTS) {
    const persona = personas.find((candidate) => candidate.hardhatIndex === post.accountIndex);
    assert.ok(persona, `no persona for HH#${post.accountIndex}`);
    assert.ok(
      persona.signsNaturals.includes(post.statementId),
      `HH#${post.accountIndex} does not sign ${post.statementId}`,
    );
    const cid = cids.get(post.statementId);
    assert.ok(cid, post.statementId);
    const parsed = parseVolunteerDiscoveryDocument(documentForWorkSkillPost(post, cid));
    assert.equal(parsed?.statementCid, cid);
    assert.deepEqual(parsed?.skills, post.skills.map((skill) => skill.toLowerCase()));
  }
});
