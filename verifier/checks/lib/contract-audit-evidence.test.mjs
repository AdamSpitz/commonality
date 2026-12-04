import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('both audit leaves fail on a high finding and preserve the evidence prompt', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'contract-audit-evidence-'));
  try {
    for (const leaf of ['intent', 'audit']) {
      const review = {
        status: 'fail', summary: 'Fixture only', reportMarkdown: 'Fixture report',
        filesRead: ['hardhat/contracts/individual-projects/AssuranceContracts.sol'],
        findings: [{ severity: leaf === 'audit' ? 'high' : 'medium', evidence: ['looks bad'] }],
      };
      const artifactDirectory = path.join(directory, leaf);
      const run = spawnSync(process.execPath, [fileURLToPath(new URL(`../review/security-contract-${leaf}.mjs`, import.meta.url))], {
        encoding: 'utf8',
        env: { ...process.env,
          VERIFIER_INPUTS: '[]', VERIFIER_WORKSPACE: directory,
          VERIFIER_ARTIFACTS_DIR: artifactDirectory,
          COMMONALITY_VERIFIER_LLM_RESPONSE: '', COMMONALITY_VERIFIER_DUMP_PROMPT: '',
          [`COMMONALITY_VERIFIER_CONTRACT_${leaf.toUpperCase()}_MODEL`]: 'xai/grok-4.7',
          [`COMMONALITY_VERIFIER_CONTRACT_${leaf.toUpperCase()}_FIXTURE_RESPONSE`]: JSON.stringify(review),
        },
      });
      assert.equal(run.status, 0, run.stderr);
      const result = JSON.parse(run.stdout);
      assert.equal(result.status, 'fail');
      assert.match(readFileSync(path.join(artifactDirectory, 'prompt.md'), 'utf8'), /Err toward false positives/);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
