import assert from 'node:assert/strict';
import {
  assembleProjectRequestBoard,
  decisionFor,
  paymentEvidenceFromChainPayments,
  totalsForRequest,
  type NoteBackingSnapshot,
  type PaymentEvidence,
  type ProjectWorkAuthority,
  type ProjectRequestRefUpdate,
} from './fold.js';
import {
  buildContributionLinkDocument,
  buildProviderAcceptanceDocument,
  buildFundingDecisionDocument,
  buildFundingOfferDocument,
  buildProjectRequestDocument,
  buildProjectResponseDocument,
  cidForProjectRequestDocument,
  parseProjectRequestRecord,
  type ResponseBody,
} from './documents.js';
import { acceptanceRefName, contributionLinkRefName, decisionRefName, offerRefName, requestRefName, responseRefName } from './names.js';
import type { DisplayableDocument } from '../displayable-documents/displayable-document.js';

const DONOR = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ALICE = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const BOB = '0xcccccccccccccccccccccccccccccccccccccccc';
const USDC = '0x1111111111111111111111111111111111111111';
const PROJECT_A = '0x2222222222222222222222222222222222222222';
const PROJECT_B = '0x3333333333333333333333333333333333333333';
const NOW = Date.parse('2026-10-01T00:00:00Z');

function docEntry(document: DisplayableDocument) {
  return [cidForProjectRequestDocument(document), { document, retracted: false }] as const;
}

const CHAIN = 84532;
const TX = `0x${'11'.repeat(32)}`;
const REFUND_TX = `0x${'22'.repeat(32)}`;

function linkedBoard(input: {
  payments?: PaymentEvidence[];
  projectAuthority?: ProjectWorkAuthority[];
  refundTxHash?: string | null;
  amount?: string;
  token?: string;
  projectAddress?: string;
  chainId?: number;
  txHash?: string;
  provider?: string;
  acceptanceOwner?: string;
  workItemIds?: string[];
  citeCurrentResponse?: boolean;
} = {}) {
  const chainId = input.chainId ?? CHAIN;
  const provider = input.provider ?? ALICE;
  const projectAddress = input.projectAddress ?? PROJECT_A;
  const token = input.token ?? USDC;
  const amount = input.amount ?? '3000000';
  const workItemIds = input.workItemIds ?? ['playground:design-build'];
  const request = buildProjectRequestDocument({
    slug: 'park', outcome: 'A park', requirements: [], participationLimits: [], statementCids: [], contextNote: '', responseDeadline: null, previousCid: null,
  });
  const requestCid = cidForProjectRequestDocument(request);
  const offer = buildFundingOfferDocument({
    slug: 'gift', requestVersionCid: requestCid, amount, token, chainId, expiry: '2026-12-01T00:00:00Z',
    approvalAuthority: 'offer-author', conditions: '', backingNoteId: null, status: 'open', previousCid: null,
  });
  const response = buildProjectResponseDocument({
    slug: 'build', requestVersionCid: requestCid, chainId, projectAddress, providerAddress: provider,
    workItemIds, scope: 'Build it', exceptions: '', capacity: '', previousCid: null,
  });
  const responseCid = cidForProjectRequestDocument(response);
  const acceptance = buildProviderAcceptanceDocument({
    responseOwner: ALICE, responseSlug: 'build',
    responseVersionCid: input.citeCurrentResponse === false ? cidForProjectRequestDocument(request) : responseCid,
    capacity: 'I accept', previousCid: null,
  });
  const link = buildContributionLinkDocument({
    slug: 'payment', offerVersionCid: cidForProjectRequestDocument(offer), responseVersionCid: responseCid,
    chainId, projectAddress, txHash: input.txHash ?? TX, amount, token,
    refundTxHash: input.refundTxHash ?? null, previousCid: null,
  });
  const documents = new Map([docEntry(request), docEntry(offer), docEntry(response), docEntry(acceptance), docEntry(link)]);
  let log = 0;
  const updates: ProjectRequestRefUpdate[] = [];
  const push = (owner: string, name: string, document: DisplayableDocument) => {
    log += 1;
    updates.push({ owner, name, value: cidForProjectRequestDocument(document), blockNumber: '2', logIndex: log, timestamp: String(NOW / 1000) });
  };
  push(DONOR, requestRefName('park'), request);
  push(DONOR, offerRefName('gift'), offer);
  push(ALICE, responseRefName('build'), response);
  push(input.acceptanceOwner ?? provider, acceptanceRefName(ALICE, 'build'), acceptance);
  push(DONOR, contributionLinkRefName('payment'), link);
  return assembleProjectRequestBoard({
    updates,
    documentsByCid: documents,
    notes: [],
    settlementTokens: [USDC],
    nowMs: NOW,
    paymentEvidence: input.payments,
    projectAuthority: input.projectAuthority,
  });
}

function evidence(kind: PaymentEvidence['kind'], amount: bigint, overrides: Partial<PaymentEvidence> = {}): PaymentEvidence {
  return {
    kind,
    chainId: CHAIN,
    projectAddress: PROJECT_A,
    token: USDC,
    txHash: kind === 'refund' ? REFUND_TX : TX,
    amount,
    ...overrides,
  };
}

describe('fundable work requests', () => {
  it('keeps the playground offers, competing responses, decline, contribution, and withdrawn backing distinct', () => {
    const request = buildProjectRequestDocument({
      slug: 'cedarvale-playground',
      outcome: 'An accessible playground in Cedarvale Park',
      requirements: ['public access', 'no party branding', 'maintenance plan'],
      participationLimits: ['funding this does not endorse unrelated politics'],
      statementCids: [],
      contextNote: 'Bridge cluster agreed the requirements.',
      responseDeadline: '2026-12-01T00:00:00Z',
      previousCid: null,
    });
    const requestCid = cidForProjectRequestDocument(request);
    const revised = buildProjectRequestDocument({
      slug: 'cedarvale-playground',
      outcome: 'An accessible playground in Cedarvale Park with a quiet corner',
      requirements: ['public access', 'no party branding', 'maintenance plan', 'quiet corner'],
      participationLimits: [],
      statementCids: [],
      contextNote: '',
      responseDeadline: null,
      previousCid: requestCid,
    });

    const backed = buildFundingOfferDocument({
      slug: 'set-aside',
      requestVersionCid: requestCid,
      amount: '8000000',
      token: USDC,
      chainId: 84532,
      expiry: '2026-12-01T00:00:00Z',
      approvalAuthority: 'offer-author',
      conditions: '',
      backingNoteId: '9',
      status: 'open',
      previousCid: null,
    });
    const withdrawn = buildFundingOfferDocument({
      slug: 'set-aside',
      requestVersionCid: requestCid,
      amount: '8000000',
      token: USDC,
      chainId: 84532,
      expiry: '2026-12-01T00:00:00Z',
      approvalAuthority: 'offer-author',
      conditions: '',
      backingNoteId: null,
      status: 'withdrawn',
      previousCid: cidForProjectRequestDocument(backed),
    });
    const intention = buildFundingOfferDocument({
      slug: 'intention',
      requestVersionCid: requestCid,
      amount: '3000000',
      token: USDC,
      chainId: 84532,
      expiry: '2026-12-01T00:00:00Z',
      approvalAuthority: 'offer-author',
      conditions: '',
      backingNoteId: null,
      status: 'open',
      previousCid: null,
    });
    const secondBacked = buildFundingOfferDocument({
      slug: 'same-note',
      requestVersionCid: requestCid,
      amount: '8000000',
      token: USDC,
      chainId: 84532,
      expiry: '2026-12-01T00:00:00Z',
      approvalAuthority: 'offer-author',
      conditions: '',
      backingNoteId: '9',
      status: 'open',
      previousCid: null,
    });

    const responseA = buildProjectResponseDocument({
      slug: 'design-build',
      requestVersionCid: requestCid,
      chainId: 84532,
      projectAddress: PROJECT_A,
      providerAddress: ALICE,
      workItemIds: ['playground:design-build'],
      scope: 'Design and build the playground',
      exceptions: 'Does not include the quiet corner added later',
      capacity: 'Can start in November',
      previousCid: null,
    });
    const responseB = buildProjectResponseDocument({
      slug: 'design-build',
      requestVersionCid: requestCid,
      chainId: 84532,
      projectAddress: PROJECT_B,
      providerAddress: BOB,
      workItemIds: ['playground:other-design'],
      scope: 'A different design and build',
      exceptions: '',
      capacity: 'Can start in October',
      previousCid: null,
    });
    const acceptance = buildProviderAcceptanceDocument({
      responseOwner: ALICE,
      responseSlug: 'design-build',
      responseVersionCid: cidForProjectRequestDocument(responseA),
      capacity: 'I will do this scope',
      previousCid: null,
    });
    const decline = buildFundingDecisionDocument({
      offerOwner: DONOR,
      offerSlug: 'intention',
      responseOwner: BOB,
      responseSlug: 'design-build',
      offerVersionCid: cidForProjectRequestDocument(intention),
      responseVersionCid: cidForProjectRequestDocument(responseB),
      outcome: 'decline',
      explanation: 'The design misses the access requirement.',
      previousCid: null,
    });
    const approval = buildFundingDecisionDocument({
      offerOwner: DONOR,
      offerSlug: 'intention',
      responseOwner: ALICE,
      responseSlug: 'design-build',
      offerVersionCid: cidForProjectRequestDocument(intention),
      responseVersionCid: cidForProjectRequestDocument(responseA),
      outcome: 'approve',
      explanation: '',
      previousCid: null,
    });
    const paid = buildContributionLinkDocument({
      slug: 'alice-payment',
      offerVersionCid: cidForProjectRequestDocument(intention),
      responseVersionCid: cidForProjectRequestDocument(responseA),
      chainId: 84532,
      projectAddress: PROJECT_A,
      txHash: `0x${'ab'.repeat(32)}`,
      amount: '3000000',
      token: USDC,
      refundTxHash: null,
      previousCid: null,
    });
    const refunded = buildContributionLinkDocument({
      slug: 'alice-payment',
      offerVersionCid: cidForProjectRequestDocument(intention),
      responseVersionCid: cidForProjectRequestDocument(responseA),
      chainId: 84532,
      projectAddress: PROJECT_A,
      txHash: `0x${'ab'.repeat(32)}`,
      amount: '3000000',
      token: USDC,
      refundTxHash: `0x${'cd'.repeat(32)}`,
      previousCid: cidForProjectRequestDocument(paid),
    });

    const documents = new Map<string, { document: DisplayableDocument; retracted: boolean }>([
      docEntry(request),
      docEntry(revised),
      docEntry(backed),
      docEntry(withdrawn),
      docEntry(intention),
      docEntry(secondBacked),
      docEntry(responseA),
      docEntry(responseB),
      docEntry(acceptance),
      docEntry(decline),
      docEntry(approval),
      docEntry(paid),
      docEntry(refunded),
    ]);

    let log = 0;
    const updates: ProjectRequestRefUpdate[] = [];
    const push = (owner: string, name: string, document: DisplayableDocument) => {
      log += 1;
      updates.push({
        owner,
        name,
        value: cidForProjectRequestDocument(document),
        blockNumber: '10',
        logIndex: log,
        timestamp: String(NOW / 1000),
      });
    };
    push(DONOR, requestRefName('cedarvale-playground'), request);
    push(DONOR, requestRefName('cedarvale-playground'), revised);
    push(DONOR, offerRefName('set-aside'), backed);
    push(DONOR, offerRefName('set-aside'), withdrawn);
    push(DONOR, offerRefName('intention'), intention);
    push(DONOR, offerRefName('same-note'), secondBacked);
    push(ALICE, responseRefName('design-build'), responseA);
    push(BOB, responseRefName('design-build'), responseB);
    push(ALICE, acceptanceRefName(ALICE, 'design-build'), acceptance);
    push(DONOR, decisionRefName(DONOR, 'intention', BOB, 'design-build'), decline);
    push(DONOR, decisionRefName(DONOR, 'intention', ALICE, 'design-build'), approval);
    push(DONOR, contributionLinkRefName('alice-payment'), paid);
    push(DONOR, contributionLinkRefName('alice-payment'), refunded);

    const note: NoteBackingSnapshot = {
      id: '9',
      active: true,
      tokenType: 0,
      token: USDC,
      amount: '8000000',
      owner: DONOR,
    };
    const stranger: NoteBackingSnapshot = { ...note, id: '10', owner: BOB };
    const playgroundAuthority: ProjectWorkAuthority[] = [{
      chainId: 84532,
      projectAddress: PROJECT_A,
      beneficiaryAddress: ALICE,
      workItemIds: ['playground:design-build'],
    }];
    const board = assembleProjectRequestBoard({
      updates,
      documentsByCid: documents,
      notes: [note, stranger],
      settlementTokens: [USDC],
      nowMs: NOW,
      projectAuthority: playgroundAuthority,
    });

    const requestRecord = board.requests[0]!;
    assert.equal(requestRecord.versions.length, 2);
    assert.equal(requestRecord.current?.body.outcome.includes('quiet corner'), true);
    assert.equal(requestRecord.versions[0]?.body.requirements.includes('quiet corner'), false);

    const totals = totalsForRequest(board, requestRecord, NOW);
    assert.equal(totals.length, 1);
    assert.equal(totals[0]?.unfundedIntention, 3000000n);
    assert.equal(totals[0]?.verifiedBacking, 8000000n);
    assert.equal(totals[0]?.approved, 3000000n);
    assert.equal(totals[0]?.contributed, 0n);
    assert.equal(totals[0]?.refunded, 3000000n);
    assert.equal(totals[0]?.verifiedContributed, 0n);
    assert.equal(totals[0]?.verifiedRefunded, 0n);

    const liveBacking = board.backing.filter((slice) => slice.recognized > 0n);
    assert.equal(liveBacking.length, 1);
    assert.equal(liveBacking[0]?.offerSlug, 'same-note');

    const alice = board.responses.find((response) => response.actor === ALICE);
    const bob = board.responses.find((response) => response.actor === BOB);
    const intentionOffer = board.offers.find((offer) => offer.slug === 'intention')!;
    assert.equal(decisionFor(board, intentionOffer, bob!)?.current?.body.outcome, 'decline');
    assert.equal(decisionFor(board, intentionOffer, alice!)?.current?.body.outcome, 'approve');
    assert.equal(board.acceptances[0]?.authorityMatchesProvider, true);
    assert.notEqual(alice?.current?.body.workItemIds[0], bob?.current?.body.workItemIds[0]);

    // A new response version requires a new acceptance and funding decision.
    const revisedResponse = buildProjectResponseDocument({
      ...(parseProjectRequestRecord(responseA)!.body as ResponseBody),
      scope: 'A revised scope',
      previousCid: cidForProjectRequestDocument(responseA),
    });
    documents.set(...docEntry(revisedResponse));
    push(ALICE, responseRefName('design-build'), revisedResponse);
    const revisedBoard = assembleProjectRequestBoard({ updates, documentsByCid: documents, notes: [note], settlementTokens: [USDC], nowMs: NOW, projectAuthority: playgroundAuthority });
    const revisedAlice = revisedBoard.responses.find((response) => response.actor === ALICE)!;
    assert.equal(revisedBoard.acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(decisionFor(revisedBoard, revisedBoard.offers.find((offer) => offer.slug === 'intention')!, revisedAlice), null);
    assert.equal(totalsForRequest(revisedBoard, revisedBoard.requests[0]!, NOW)[0]?.approved, 0n);

    // Notes on this chain cannot back an offer that declares another chain.
    const otherChainBoard = assembleProjectRequestBoard({ updates, documentsByCid: documents, notes: [note], settlementTokens: [USDC], nowMs: NOW, chainId: 1 });
    assert.equal(otherChainBoard.backing.every((slice) => slice.recognized === 0n), true);
  });

  it('does not treat another person\'s note or a receipt note as backing', () => {
    const request = buildProjectRequestDocument({
      slug: 'park',
      outcome: 'A park',
      requirements: [],
      participationLimits: [],
      statementCids: [],
      contextNote: '',
      responseDeadline: null,
      previousCid: null,
    });
    const offer = buildFundingOfferDocument({
      slug: 'borrowed',
      requestVersionCid: cidForProjectRequestDocument(request),
      amount: '5',
      token: USDC,
      chainId: 1,
      expiry: '2026-12-01T00:00:00Z',
      approvalAuthority: 'offer-author',
      conditions: '',
      backingNoteId: '4',
      status: 'open',
      previousCid: null,
    });
    const documents = new Map([docEntry(request), docEntry(offer)]);
    const updates: ProjectRequestRefUpdate[] = [
      { owner: DONOR, name: requestRefName('park'), value: cidForProjectRequestDocument(request), blockNumber: '1', logIndex: 0, timestamp: '1' },
      { owner: DONOR, name: offerRefName('borrowed'), value: cidForProjectRequestDocument(offer), blockNumber: '1', logIndex: 1, timestamp: '1' },
    ];
    const receipt = assembleProjectRequestBoard({
      updates,
      documentsByCid: documents,
      notes: [{ id: '4', active: true, tokenType: 1, token: USDC, amount: '5', owner: DONOR }],
      settlementTokens: [USDC],
      nowMs: NOW,
    });
    assert.equal(receipt.backing[0]?.unavailableReason, 'not-settlement-note');

    const foreign = assembleProjectRequestBoard({
      updates,
      documentsByCid: documents,
      notes: [{ id: '4', active: true, tokenType: 0, token: USDC, amount: '5', owner: BOB }],
      settlementTokens: [USDC],
      nowMs: NOW,
    });
    assert.equal(foreign.backing[0]?.unavailableReason, 'author-lacks-authority');
  });

  it('normalizes document slugs and ignores malformed published amounts', () => {
    const request = buildProjectRequestDocument({ slug: ' Park ', outcome: 'A park', requirements: [], participationLimits: [], statementCids: [], contextNote: '', responseDeadline: null, previousCid: null });
    assert.equal(request.extras?.slug, 'park');
    const offer = buildFundingOfferDocument({ slug: ' Gift ', requestVersionCid: cidForProjectRequestDocument(request), amount: '5', token: USDC, chainId: 1, expiry: '2026-12-01T00:00:00Z', approvalAuthority: 'offer-author', conditions: '', backingNoteId: null, status: 'open', previousCid: null });
    assert.equal(offer.extras?.slug, 'gift');
    for (const amount of ['garbage', '-5', '00']) {
      const malformed = { ...offer, extras: { ...offer.extras, amount } };
      assert.equal(parseProjectRequestRecord(malformed), null);
      const board = assembleProjectRequestBoard({
        updates: [{ owner: DONOR, name: offerRefName('gift'), value: cidForProjectRequestDocument(malformed), blockNumber: '1', logIndex: 0, timestamp: '1' }],
        documentsByCid: new Map([docEntry(malformed)]), notes: [], settlementTokens: [USDC], nowMs: NOW,
      });
      assert.equal(board.offers[0]?.current, null);
    }
  });

  it('verifies a contribution only on an exact chain match and does not require the buyer to be the offer author', () => {
    const matched = linkedBoard({
      payments: [evidence('contribution', 3000000n)],
    });
    const totals = totalsForRequest(matched, matched.requests[0]!, NOW);
    assert.equal(totals[0]?.contributed, 3000000n);
    assert.equal(totals[0]?.verifiedContributed, 3000000n);
    assert.equal(totals[0]?.refunded, 0n);
    assert.equal(totals[0]?.verifiedRefunded, 0n);

    for (const payments of [
      [evidence('contribution', 2999999n)],
      [evidence('contribution', 3000001n)],
      [evidence('contribution', 3000000n, { token: PROJECT_B })],
      [evidence('contribution', 3000000n, { projectAddress: PROJECT_B })],
      [evidence('contribution', 3000000n, { chainId: 1 })],
      [evidence('contribution', 3000000n, { txHash: REFUND_TX })],
      [],
    ]) {
      const board = linkedBoard({ payments });
      const row = totalsForRequest(board, board.requests[0]!, NOW)[0];
      assert.equal(row?.contributed, 3000000n);
      assert.equal(row?.verifiedContributed, 0n);
    }
  });

  it('verifies a refund only for the exact linked amount and still reports the author amount', () => {
    const exact = linkedBoard({
      refundTxHash: REFUND_TX,
      payments: [evidence('contribution', 3000000n), evidence('refund', 3000000n)],
    });
    const exactTotals = totalsForRequest(exact, exact.requests[0]!, NOW)[0];
    assert.equal(exactTotals?.contributed, 0n);
    assert.equal(exactTotals?.refunded, 3000000n);
    assert.equal(exactTotals?.verifiedContributed, 3000000n);
    assert.equal(exactTotals?.verifiedRefunded, 3000000n);

    for (const amount of [1n, 2999999n, 3000001n]) {
      const board = linkedBoard({
        refundTxHash: REFUND_TX,
        payments: [evidence('refund', amount)],
      });
      const row = totalsForRequest(board, board.requests[0]!, NOW)[0];
      assert.equal(row?.refunded, 3000000n);
      assert.equal(row?.verifiedRefunded, 0n);
      assert.equal(row?.verifiedContributed, 0n);
    }
  });

  it('keeps provider authority false unless project beneficiary and registered work ids agree', () => {
    const authority: ProjectWorkAuthority = {
      chainId: CHAIN,
      projectAddress: PROJECT_A,
      beneficiaryAddress: ALICE,
      workItemIds: ['playground:design-build', 'playground:quiet-corner'],
    };
    assert.equal(linkedBoard({ projectAuthority: [authority] }).acceptances[0]?.authorityMatchesProvider, true);
    assert.equal(linkedBoard().acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(linkedBoard({ projectAuthority: [{ ...authority, beneficiaryAddress: BOB }] }).acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(linkedBoard({ projectAuthority: [{ ...authority, chainId: 1 }] }).acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(linkedBoard({ projectAuthority: [{ ...authority, workItemIds: ['playground:quiet-corner'] }] }).acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(linkedBoard({ projectAuthority: [authority], acceptanceOwner: BOB }).acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(linkedBoard({ projectAuthority: [authority], citeCurrentResponse: false }).acceptances[0]?.authorityMatchesProvider, false);
    assert.equal(linkedBoard({ projectAuthority: [authority], workItemIds: ['playground:design-build', 'missing'] }).acceptances[0]?.authorityMatchesProvider, false);
  });

  it('drops chain payments that have no settlement token instead of throwing', () => {
    assert.deepEqual(paymentEvidenceFromChainPayments(CHAIN, 'contribution', [{
      projectAddress: PROJECT_A,
      transactionHash: TX,
      amount: '5',
      tokenAddress: null,
    }]), []);
    assert.equal(paymentEvidenceFromChainPayments(CHAIN, 'refund', [{
      projectAddress: PROJECT_A,
      transactionHash: REFUND_TX,
      amount: '5',
      tokenAddress: USDC,
    }]).length, 1);
  });
});
