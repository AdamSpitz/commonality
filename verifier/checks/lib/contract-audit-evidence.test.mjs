import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { contractReviewParts } from './contract-review-parts.mjs';
import { buildContractReviewPrompt } from './contract-review.mjs';

const contract = 'hardhat/contracts/individual-projects/AssuranceContracts.sol';
const spec = '../specs/tech/security.md';

test('contract review prompt says there are no tools and that all source is included', () => {
  const prompt = buildContractReviewPrompt('utils', [{ path: 'hardhat/contracts/utils/X.sol', content: 'contract X {}', target: true }], []);
  assert.match(prompt, /You have no tools/);
  assert.match(prompt, /already included in this prompt/);
  assert.match(prompt, /hardhat\/contracts\/utils\/X\.sol/);
  const retry = buildContractReviewPrompt('utils', [], [], { retry: true });
  assert.match(retry, /previous reply was not a JSON object/);
});

test('both audit leaves fail on a high finding and preserve the evidence prompt', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'contract-audit-evidence-'));
  try {
    for (const leaf of ['intent', 'audit']) {
      const review = {
        status: 'fail', summary: 'Fixture only', reportMarkdown: 'Fixture report',
        filesRead: [contract, ...(leaf === 'audit' ? ['specs/tech/security.md'] : [])],
        findings: [{ severity: leaf === 'audit' ? 'high' : 'medium', evidence: ['looks bad'] }],
      };
      const artifactDirectory = path.join(directory, leaf);
      const run = spawnSync(process.execPath, [fileURLToPath(new URL(`../review/security-contract-${leaf}.mjs`, import.meta.url))], {
        encoding: 'utf8',
        env: { ...process.env,
          VERIFIER_INPUTS: JSON.stringify([
            { kind: 'params', data: { contracts: [{ path: contract, content: 'contract Example {}', target: true }] } },
            ...(leaf === 'audit' ? [{ kind: 'file', as: 'target-spec', path: spec, content: 'A spec.' }] : []),
          ]),
          VERIFIER_WORKSPACE: directory,
          VERIFIER_PART: 'individual-projects',
          VERIFIER_ARTIFACTS_DIR: artifactDirectory,
          COMMONALITY_VERIFIER_LLM_RESPONSE: '', COMMONALITY_VERIFIER_DUMP_PROMPT: '',
          [`COMMONALITY_VERIFIER_CONTRACT_${leaf.toUpperCase()}_MODEL`]: 'xai/grok-4.7',
          [`COMMONALITY_VERIFIER_CONTRACT_${leaf.toUpperCase()}_FIXTURE_RESPONSE`]: JSON.stringify(review),
        },
      });
      assert.equal(run.status, 0, run.stderr);
      const result = JSON.parse(run.stdout);
      assert.equal(result.status, 'fail');
      const prompt = readFileSync(path.join(artifactDirectory, 'prompt.md'), 'utf8');
      assert.match(prompt, /Err toward false positives/);
      assert.equal(prompt.includes('A spec.'), leaf === 'audit');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('only the changed contract group and groups that import it receive changed snapshots', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'contract-review-parts-'));
  const previous = process.env.VERIFIER_WORKSPACE;
  const workspace = path.join(root, 'verifier');
  try {
    process.env.VERIFIER_WORKSPACE = workspace;
    for (const group of ['base', 'consumer', 'unrelated', 'test']) {
      mkdirSync(path.join(root, 'hardhat/contracts', group), { recursive: true });
    }
    mkdirSync(workspace);
    const write = (file, source) => writeFileSync(path.join(root, 'hardhat/contracts', file), source);
    write('base/Base.sol', 'contract Base {}');
    write('consumer/Main.sol', '/* import "./Missing.sol"; */ import { Base as Parent } from "../base/Base.sol"; contract Main is Parent {}');
    write('unrelated/Other.sol', 'contract Other {}');
    write('test/Test.sol', 'contract Test {}');
    const before = await contractReviewParts({ withSpecs: false, memoize: true });
    write('base/Base.sol', 'contract Base { uint256 count; }');
    const after = await contractReviewParts({ withSpecs: false, memoize: true });
    assert.deepEqual(after.map((part) => part.id), ['base', 'consumer', 'unrelated']);
    assert.deepEqual(after.filter((part, i) => JSON.stringify(part) !== JSON.stringify(before[i])).map((part) => part.id), [
      'base', 'consumer',
    ]);
  } finally {
    if (previous === undefined) delete process.env.VERIFIER_WORKSPACE;
    else process.env.VERIFIER_WORKSPACE = previous;
    rmSync(root, { recursive: true, force: true });
  }
});
