import { strict as assert } from 'node:assert';
import { describe, it } from 'mocha';
import {
  buildBridgeDocument,
  linksABridgeNeeds,
  parseBridgeDocument,
  previewBridgeCid,
  type BridgeFields,
} from './bridge.js';
import {
  NOT_IN_THIS_SET,
  buildBridgeSetDocument,
  parseBridgeSetDocument,
  projectBridgeSet,
  validateInclusionAgainstBridge,
  type BridgeSetFields,
} from './bridge-set.js';

const author = '0x1111111111111111111111111111111111111111' as const;
const campOwner = '0x2222222222222222222222222222222222222222' as const;

function bridge(): BridgeFields {
  return {
    topic: 'abortion cutoff',
    author,
    commonGround: 'bafycommon',
    handle: { owner: author, slug: 'cutoff' },
    camps: [
      {
        label: 'access',
        natural: 'bafynatural-a',
        modified: 'bafymod-a',
        naturalSource: { owner: campOwner, slug: 'access-board', rosterCid: 'bafyroster-a' },
        modifiedImpliesNatural: true,
      },
      {
        label: 'later',
        modified: 'bafymod-b',
      },
    ],
  };
}

describe('sealed bridges and bridge sets', () => {
  it('round-trips a bridge and records the links it needs', () => {
    const fields = bridge();
    const parsed = parseBridgeDocument(buildBridgeDocument(fields));
    assert.equal(parsed?.topic, 'abortion cutoff');
    assert.equal(parsed?.camps[0]?.naturalSource?.rosterCid, 'bafyroster-a');
    assert.equal(previewBridgeCid(fields), previewBridgeCid(parsed!));
    const roles = linksABridgeNeeds(fields).map((link) => link.role);
    assert.deepEqual(roles, ['modified-to-common', 'natural-to-modified', 'modified-to-natural', 'modified-to-common']);
  });

  it('refuses to include the same bridge twice', () => {
    const cid = previewBridgeCid(bridge());
    const fields: BridgeSetFields = {
      title: 'Where they meet',
      note: '',
      author,
      camps: ['left', 'right'],
      bridges: [
        { bridgeCid: cid, campMap: { access: 'left', later: 'right' } },
        { bridgeCid: cid, campMap: { access: 'left', later: 'right' } },
      ],
    };
    assert.throws(() => buildBridgeSetDocument(fields), /only once/);
  });

  it('leaves an empty cell when a camp is not in the set, and notices staleness', () => {
    const fields = bridge();
    const cid = previewBridgeCid(fields);
    const set: BridgeSetFields = {
      title: "Alice's hypothesis",
      note: 'One topic.',
      author,
      camps: ['left', 'libertarian'],
      bridges: [{
        bridgeCid: cid,
        campMap: { access: 'left', later: NOT_IN_THIS_SET },
      }],
    };
    const parsed = parseBridgeSetDocument(buildBridgeSetDocument(set));
    assert.equal(parsed?.bridges.length, 1);
    assert.equal(validateInclusionAgainstBridge(parsed!.bridges[0]!, fields, parsed!.camps), null);
    const view = projectBridgeSet({
      set: parsed!,
      bridgesByCid: new Map([[cid, fields]]),
      latestBridgeCid: () => 'bafynewer',
      latestRosterCid: () => 'bafyroster-new',
    });
    assert.equal(view.columns[0]?.newerBridge, true);
    assert.equal(view.columns[0]?.cells[0]?.naturalStale, true);
    assert.equal(view.columns[0]?.cells[1]?.empty, true);
    assert.equal(view.columns[0]?.author, author);
  });
});
