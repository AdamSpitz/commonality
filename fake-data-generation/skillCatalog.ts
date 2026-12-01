/**
 * Shared skill vocabulary for fake users and fake projects.
 *
 * A user has skills they can offer. A project names skills it needs.
 * Generators turn those into skill pledges and skill requests
 * (specs/product/volunteer-discovery.md), not into money pledges.
 */

import { createHash } from 'node:crypto';

export const FAKE_SKILLS = [
  'grant writing',
  'bookkeeping',
  'web design',
  'graphic design',
  'translation',
  'legal research',
  'data cleanup',
  'copy editing',
  'event hosting',
  'outreach',
] as const;

export type FakeSkill = (typeof FAKE_SKILLS)[number];

export function isFakeSkill(value: string): value is FakeSkill {
  return (FAKE_SKILLS as readonly string[]).includes(value);
}

function index(seed: string, salt: string, modulo: number): number {
  const hash = createHash('sha256').update(`${seed}:${salt}`).digest();
  return hash.readUInt32BE(0) % modulo;
}

/** One or two catalog skills. `salt` keeps two calls for the same seed apart. */
export function pickFakeSkills(seed: string, salt: string): FakeSkill[] {
  const first = FAKE_SKILLS[index(seed, `${salt}:a`, FAKE_SKILLS.length)]!;
  if (index(seed, `${salt}:count`, 2) === 0) return [first];
  const second = FAKE_SKILLS[index(seed, `${salt}:b`, FAKE_SKILLS.length)]!;
  return second === first ? [first] : [first, second];
}

/**
 * Skills a project needs. Prefer a skill someone on the cause already has,
 * so a generated world contains matches as well as unmet requests.
 */
export function pickRequiredSkills(
  seed: string,
  salt: string,
  offeredOnCause: readonly string[],
): FakeSkill[] {
  const offered = offeredOnCause.filter(isFakeSkill);
  if (offered.length > 0 && index(seed, `${salt}:match`, 5) < 3) {
    const matched = offered[index(seed, `${salt}:which`, offered.length)]!;
    const extra = pickFakeSkills(seed, `${salt}:extra`);
    const second = extra.find((skill) => skill !== matched);
    return index(seed, `${salt}:two`, 2) === 0 || !second ? [matched] : [matched, second];
  }
  return pickFakeSkills(seed, salt);
}

export function workSkillNote(kind: 'pledge' | 'request', skills: readonly string[]): string {
  const list = skills.join(' and ');
  return kind === 'pledge'
    ? `I can help with ${list} toward this statement. I am not offering to run a project.`
    : `This work needs someone who can do ${list}. The project still needs a lead.`;
}
