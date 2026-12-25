import { strict as assert } from 'node:assert';
import { describe, it } from 'mocha';
import { buildBridgeDocument, linksABridgeNeeds, parseBridgeDocument, type BridgeFields } from './bridge.js';
import { parentToModifiedFromTriple, type TripleDraft } from './bridge-triple.js';
import { createStatement } from './displayable-document.js';

const author = '0x1111111111111111111111111111111111111111' as const;

function bridge(): BridgeFields {
  return {
    topic: 'one topic',
    author,
    commonGround: 'bafybridge',
    camps: [{
      label: 'one side',
      natural: 'bafyparent',
      modified: 'bafymodified',
    }],
  };
}

describe('conceptspace acceptance documents', () => {
  it('round-trips a sealed bridge', () => {
    const doc = buildBridgeDocument(bridge());
    assert.equal(doc.extras?.kind, 'causestarter.bridge');
    const parsed = parseBridgeDocument(doc);
    assert.equal(parsed?.author, author);
    assert.equal(linksABridgeNeeds(parsed!)[0]?.role, 'modified-to-common');
    assert.equal(linksABridgeNeeds(parsed!)[1]?.role, 'natural-to-modified');
  });

  it('follows parent→modified, not parent→common ground', () => {
    const triple: TripleDraft = {
      mediatorName: 'A human mediator',
      mediatorNote: '',
      sideA: {
        label: 'One side',
        parentCid: 'bafyparent',
        parentText: '',
        modifiedText: '',
        modifiedCid: 'bafymodified',
      },
      sideB: {
        label: 'The other side',
        parentCid: '',
        parentText: 'not published yet',
        modifiedText: 'also not published',
        modifiedCid: '',
      },
      commonGroundText: '',
      commonGroundCid: 'bafybridge',
    };
    assert.deepEqual(parentToModifiedFromTriple(triple), [{
      targetStatementCid: 'bafyparent',
      suggestedStatementCid: 'bafymodified',
    }]);
  });

  it('can still publish a statement without a payment module', () => {
    const doc = createStatement({ content: 'A sentence.', topic: 'test' });
    assert.equal(typeof doc.content, 'string');
  });
});
