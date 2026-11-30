import assert from 'node:assert/strict';
import test from 'node:test';
import { isFakeSkill, pickFakeSkills, pickRequiredSkills } from '../skillCatalog.js';

test('fake skill assignment stays in the catalog and can match an offer', () => {
  const skills = pickFakeSkills('seed', 'user-001');
  assert.ok(skills.length >= 1 && skills.length <= 2);
  assert.ok(skills.every(isFakeSkill));
  const required = pickRequiredSkills('seed', 'project-001', skills);
  assert.ok(required.some((skill) => skills.includes(skill)));
});
