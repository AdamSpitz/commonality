import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProjectRequestDocument, parseProjectRequestRecord } from '@commonality/sdk/project-requests';
import { loadTinyClusterDefs } from '../seedTinyCluster.js';
import {
  TINY_PROJECT_REQUESTS,
  requestBodyForTinyProjectRequest,
} from '../seedProjectRequests.js';
import { tinyStatementCidMap } from '../seedWorkSkills.js';

test('tiny project requests name statements their persona already signs', () => {
  const personas = loadTinyClusterDefs().flatMap((cluster) => cluster.personas);
  const cids = tinyStatementCidMap();
  assert.ok(TINY_PROJECT_REQUESTS.length >= 3);
  const slugs = new Set(TINY_PROJECT_REQUESTS.map((request) => request.slug));
  assert.equal(slugs.size, TINY_PROJECT_REQUESTS.length);

  for (const request of TINY_PROJECT_REQUESTS) {
    const persona = personas.find((candidate) => candidate.hardhatIndex === request.accountIndex);
    assert.ok(persona, `no persona for HH#${request.accountIndex}`);
    for (const statementId of request.statementIds) {
      assert.ok(
        persona.signsNaturals.includes(statementId),
        `HH#${request.accountIndex} does not sign ${statementId}`,
      );
    }
    const body = requestBodyForTinyProjectRequest(request, cids);
    const parsed = parseProjectRequestRecord(buildProjectRequestDocument(body));
    assert.equal(parsed?.kind, 'commonality.project-request');
    if (parsed?.kind === 'commonality.project-request') {
      assert.equal(parsed.body.outcome, request.outcome);
      assert.deepEqual(parsed.body.statementCids, request.statementIds.map((id) => cids.get(id)));
    }
  }
});
