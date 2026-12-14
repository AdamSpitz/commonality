import assert from 'assert';
import { encodeAbiParameters, encodeEventTopics } from 'viem';
import type {
  BeneficiaryControlTakenEvent,
  BeneficiaryControlReleasedEvent,
  BeneficiaryVerifiedEvent,
  PayoutAddressRotatedEvent,
  ContentItemRegisteredEvent,
  ContractVetoedEvent,
  CreatorContractCreatedEvent,
  DepositedEvent,
  ProspectiveContentEvent,
} from './events.js';
import { foldAllContentFundingEvents, foldContentRegistry, foldBeneficiaryEscrow, escrowBalanceKey } from './folds.js';
import {
  buildChannelCanonicalIdMap,
  getChannelOverview,
  getContentSubjectId,
  getContentAttestation,
  getStatementSupportingContent,
  selectLatestContentAttestations,
  getContentItemStatus,
  getContractsForChannel,
  getAllChannelOverviews,
  getOwnerForCanonicalChannelId,
  getVetoableContracts,
  foldProspectiveRounds,
  getMaterializedClaimStates,
} from './queries.js';
import type { Project } from '../lazy-giving/types.js';
import { createSDKMachinery } from '../../machinery.js';
import { ETH_CURRENCY } from '../../utils/currency.js';
import { cidToBytes32 } from '../../utils/cid-types.js';
import { fakeIpfsCidV1 } from '../../utils/test-helpers.js';
import type { RawEventFromCache } from '../../utils/eventCacheClient.js';
import { AlignmentAttestationsAbi, ContentRegistryAbi, BeneficiaryEscrowAbi } from '../../abis.js';
import { decodeDepositedEvent, decodeWithdrawnEvent } from '../../utils/event-decoders/content-funding.js';

const CHANNEL_A = 'twitter:uid:creator-a';
const CHANNEL_B = 'twitter:uid:creator-b';
const OWNER_A = '0x1111111111111111111111111111111111111111' as const;
const OWNER_B = '0x2222222222222222222222222222222222222222' as const;
const OWNER_C = '0x3333333333333333333333333333333333333333' as const;
const CONTRACT_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const CONTRACT_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const;
const CONTRACT_C = '0xcccccccccccccccccccccccccccccccccccccccc' as const;
const CONTENT_REGISTRY_A = '0x9999999999999999999999999999999999999999' as const;
const CONTENT_REGISTRY_B = '0x9999999999999999999999999999999999999996' as const;
const TX_HASH = '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef' as const;

function makeRegisteredEvent(overrides: Partial<ContentItemRegisteredEvent> = {}): ContentItemRegisteredEvent {
  return {
    type: 'ContentItemRegistered',
    contractAddress: CONTENT_REGISTRY_A,
    contentId: 1n,
    assuranceContract: CONTRACT_A,
    canonicalId: 'twitter:uid:creator-a:1',
    blockNumber: 100n,
    blockTimestamp: 1000n,
    transactionHash: TX_HASH,
    logIndex: 0,
    ...overrides,
  };
}

function makeVerifiedEvent(overrides: Partial<BeneficiaryVerifiedEvent> = {}): BeneficiaryVerifiedEvent {
  return {
    type: 'BeneficiaryVerified',
    contractAddress: '0x9999999999999999999999999999999999999998',
    beneficiaryId: CHANNEL_A,
    payoutAddress: OWNER_A,
    blockNumber: 90n,
    blockTimestamp: 900n,
    transactionHash: TX_HASH,
    logIndex: 0,
    ...overrides,
  };
}

function makeControlTakenEvent(overrides: Partial<BeneficiaryControlTakenEvent> = {}): BeneficiaryControlTakenEvent {
  return {
    type: 'BeneficiaryControlTaken',
    contractAddress: '0x9999999999999999999999999999999999999998',
    beneficiaryId: CHANNEL_A,
    owner: OWNER_A,
    blockNumber: 120n,
    blockTimestamp: 1200n,
    transactionHash: TX_HASH,
    logIndex: 1,
    ...overrides,
  };
}

function makeControlReleasedEvent(overrides: Partial<BeneficiaryControlReleasedEvent> = {}): BeneficiaryControlReleasedEvent {
  return {
    type: 'BeneficiaryControlReleased',
    contractAddress: '0x9999999999999999999999999999999999999998',
    beneficiaryId: CHANNEL_A,
    owner: OWNER_A,
    blockNumber: 130n,
    blockTimestamp: 1300n,
    transactionHash: TX_HASH,
    logIndex: 2,
    ...overrides,
  };
}

function makePayoutRotatedEvent(overrides: Partial<PayoutAddressRotatedEvent> = {}): PayoutAddressRotatedEvent {
  return {
    type: 'PayoutAddressRotated',
    contractAddress: '0x9999999999999999999999999999999999999998',
    beneficiaryId: CHANNEL_A,
    oldPayoutAddress: OWNER_A,
    newPayoutAddress: OWNER_C,
    blockNumber: 110n,
    blockTimestamp: 1100n,
    transactionHash: TX_HASH,
    logIndex: 1,
    ...overrides,
  };
}

function makeDepositedEvent(overrides: Partial<DepositedEvent> = {}): DepositedEvent {
  return {
    type: 'Deposited',
    contractAddress: '0x9999999999999999999999999999999999999997',
    channelId: CHANNEL_A,
    token: '0x0000000000000000000000000000000000000001',
    from: OWNER_A,
    amount: 25n,
    blockNumber: 121n,
    blockTimestamp: 1210n,
    transactionHash: TX_HASH,
    logIndex: 0,
    ...overrides,
  };
}

function makeContractCreatedEvent(overrides: Partial<CreatorContractCreatedEvent> = {}): CreatorContractCreatedEvent {
  return {
    type: 'CreatorContractCreated',
    contractAddress: CONTRACT_A,
    channelId: CHANNEL_A,
    creator: OWNER_A,
    isThirdParty: true,
    paymentToken: '0x0000000000000000000000000000000000000001',
    blockNumber: 100n,
    blockTimestamp: 1000n,
    transactionHash: TX_HASH,
    logIndex: 0,
    ...overrides,
  };
}

function makeVetoedEvent(overrides: Partial<ContractVetoedEvent> = {}): ContractVetoedEvent {
  return {
    type: 'ContractVetoed',
    contractAddress: CONTRACT_C,
    channelId: CHANNEL_A,
    blockNumber: 130n,
    blockTimestamp: 1300n,
    transactionHash: TX_HASH,
    logIndex: 0,
    ...overrides,
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  const defaultErc1155 = '0xdddddddddddddddddddddddddddddddddddddddd' as const;
  return {
    id: CONTRACT_A,
    erc1155Address: defaultErc1155,
    marketplaceAddress: null,
    recipient: OWNER_A,
    fundingCurrency: ETH_CURRENCY,
    threshold: '100',
    deadline: '2000',
    totalReceived: '50',
    conditionAddress: null,
    metadataCid: undefined,
    createdAt: '1000',
    blockNumber: '100',
    ...overrides,
  };
}

describe('content-funding query helpers', () => {
  it('decodes V2 escrow logs with their beneficiary and settlement token', () => {
    const beneficiaryId = `0x${'12'.repeat(32)}` as const;
    const depositTopics = encodeEventTopics({
      abi: BeneficiaryEscrowAbi, eventName: 'DepositedV2',
      args: { beneficiaryId, token: CONTRACT_A, from: OWNER_A },
    });
    const withdrawalTopics = encodeEventTopics({
      abi: BeneficiaryEscrowAbi, eventName: 'WithdrawnV2',
      args: { beneficiaryId, token: CONTRACT_B, to: OWNER_B },
    });
    const raw = (eventName: string, topics: readonly unknown[]): RawEventFromCache => ({
      id: eventName, eventName, contractAddress: CONTRACT_C,
      blockNumber: '100', blockTimestamp: '1000', transactionHash: TX_HASH, logIndex: 0,
      topic0: topics[0] as string, topic1: topics[1] as string,
      topic2: topics[2] as string, topic3: topics[3] as string,
      data: encodeAbiParameters([{ type: 'uint256' }], [25n]),
    });
    const deposited = decodeDepositedEvent(raw('DepositedV2', depositTopics));
    const withdrawn = decodeWithdrawnEvent(raw('WithdrawnV2', withdrawalTopics));
    assert.strictEqual(deposited?.channelId, beneficiaryId);
    assert.strictEqual(deposited?.token.toLowerCase(), CONTRACT_A);
    assert.strictEqual(deposited?.from, OWNER_A);
    assert.strictEqual(deposited?.amount, 25n);
    assert.strictEqual(withdrawn?.channelId, beneficiaryId);
    assert.strictEqual(withdrawn?.token.toLowerCase(), CONTRACT_B);
    assert.strictEqual(withdrawn?.to, OWNER_B);
    assert.strictEqual(withdrawn?.amount, 25n);
  });

  it('keeps escrow deposits and withdrawals isolated by settlement token', () => {
    const first = makeDepositedEvent({ token: CONTRACT_A, amount: 25n });
    const second = makeDepositedEvent({ token: CONTRACT_B, amount: 10n });
    const initial = foldBeneficiaryEscrow([first, second]);
    const folded = foldBeneficiaryEscrow([
      { ...first, type: 'Withdrawn', to: OWNER_A, amount: 20n },
    ], initial);

    assert.deepStrictEqual(folded.balances.get(escrowBalanceKey(CHANNEL_A, CONTRACT_A)), {
      token: CONTRACT_A, balance: 5n, totalDeposited: 25n, totalWithdrawn: 20n,
    });
    assert.deepStrictEqual(folded.balances.get(escrowBalanceKey(CHANNEL_A, CONTRACT_B)), {
      token: CONTRACT_B, balance: 10n, totalDeposited: 10n, totalWithdrawn: 0n,
    });
    assert.strictEqual(initial.balances.get(escrowBalanceKey(CHANNEL_A, CONTRACT_A))?.balance, 25n);

    const multiTokenState = foldAllContentFundingEvents([], [makeVerifiedEvent()], [first, second], []);
    const overview = getChannelOverview(multiTokenState, CHANNEL_A);
    assert.strictEqual(overview.escrow.balance, 0n);
    assert.deepStrictEqual(overview.escrow.entries?.map(entry => entry.balance), [25n, 10n]);
  });

  it('reports per-item claim state against the receipt balance', async () => {
    const claimedByContentId = new Map<bigint, bigint>([[1n, 0n], [2n, 3n], [3n, 5n]]);
    const machinery = {
      publicClient: {
        async readContract({ functionName, args }: { functionName: string; args?: readonly unknown[] }) {
          if (functionName === 'prospectiveToken') return CONTRACT_B;
          if (functionName === 'prospectiveTokenId') return 0n;
          if (functionName === 'balanceOf') return 5n;
          if (functionName === 'claimedAmount') return claimedByContentId.get(args![0] as bigint)!;
          throw new Error(`unexpected read: ${functionName}`);
        },
      },
    } as unknown as Parameters<typeof getMaterializedClaimStates>[0];

    assert.deepStrictEqual(
      await getMaterializedClaimStates(machinery, CONTRACT_A, OWNER_A, [1n, 2n, 3n]),
      [
        { contentId: 1n, entitlement: 5n, claimed: 0n, claimable: 5n },
        // Claimed some, then bought more receipts: the remainder stays claimable.
        { contentId: 2n, entitlement: 5n, claimed: 3n, claimable: 2n },
        { contentId: 3n, entitlement: 5n, claimed: 5n, claimable: 0n },
      ],
    );
  });

  it('reports nothing claimable once receipts are gone but claims remain on record', async () => {
    const machinery = {
      publicClient: {
        async readContract({ functionName }: { functionName: string }) {
          if (functionName === 'prospectiveToken') return CONTRACT_B;
          if (functionName === 'prospectiveTokenId') return 0n;
          if (functionName === 'balanceOf') return 2n;
          if (functionName === 'claimedAmount') return 4n;
          throw new Error(`unexpected read: ${functionName}`);
        },
      },
    } as unknown as Parameters<typeof getMaterializedClaimStates>[0];

    assert.deepStrictEqual(
      await getMaterializedClaimStates(machinery, CONTRACT_A, OWNER_A, [1n]),
      [{ contentId: 1n, entitlement: 2n, claimed: 4n, claimable: 0n }],
    );
  });

  it('folds prospective-round events by chain order rather than fetch order', () => {
    const round = CONTRACT_A;
    const token = CONTRACT_B;
    const base = { blockTimestamp: 1n, transactionHash: TX_HASH, logIndex: 0 };
    const events: ProspectiveContentEvent[] = [
      { ...base, type: 'ContentMaterialized', contractAddress: token, blockNumber: 3n, contentId: 7n, canonicalId: 'twitter:uid:creator-a:post-7' },
      { ...base, type: 'ProspectiveRoundMaterialized', contractAddress: CONTRACT_C, blockNumber: 2n, round, tokenContract: token },
      { ...base, type: 'ProspectiveRoundCreated', contractAddress: CONTRACT_C, blockNumber: 1n, round, channelId: CHANNEL_A, receiptToken: CONTRACT_C, receiptTokenId: 0n, condition: OWNER_A },
    ];

    assert.deepStrictEqual(foldProspectiveRounds(events), [{
      round,
      channelIdHash: CHANNEL_A,
      receiptToken: CONTRACT_C,
      receiptTokenId: 0n,
      condition: OWNER_A,
      materializedToken: token,
      content: [{ contentId: 7n, canonicalId: 'twitter:uid:creator-a:post-7' }],
    }]);
  });

  const state = foldAllContentFundingEvents(
    [
      makeRegisteredEvent(),
      makeRegisteredEvent({
        contentId: 2n,
        assuranceContract: CONTRACT_B,
        canonicalId: 'twitter:uid:creator-a:2',
        logIndex: 1,
      }),
      makeRegisteredEvent({
        contentId: 3n,
        assuranceContract: CONTRACT_C,
        canonicalId: 'twitter:uid:creator-a:3',
        logIndex: 2,
      }),
      makeRegisteredEvent({
        contentId: 4n,
        assuranceContract: '0x1212121212121212121212121212121212121212',
        canonicalId: 'twitter:uid:creator-b:4',
        blockNumber: 101n,
        logIndex: 3,
      }),
    ],
    [
      makeVerifiedEvent(),
      makeControlTakenEvent(),
      makeVerifiedEvent({
        beneficiaryId: CHANNEL_B,
        payoutAddress: '0x2222222222222222222222222222222222222222',
        blockNumber: 95n,
        blockTimestamp: 950n,
        logIndex: 2,
      }),
    ],
    [makeDepositedEvent()],
    [
      makeContractCreatedEvent(),
      makeContractCreatedEvent({
        contractAddress: CONTRACT_B,
        creator: OWNER_B,
        isThirdParty: false,
        blockNumber: 110n,
        blockTimestamp: 1100n,
        logIndex: 1,
      }),
      makeContractCreatedEvent({
        contractAddress: CONTRACT_C,
        creator: OWNER_C,
        isThirdParty: true,
        blockNumber: 115n,
        blockTimestamp: 1150n,
        logIndex: 2,
      }),
      makeContractCreatedEvent({
        contractAddress: '0x1212121212121212121212121212121212121212',
        channelId: CHANNEL_B,
        creator: '0x1313131313131313131313131313131313131313',
        isThirdParty: true,
        blockNumber: 101n,
        blockTimestamp: 1010n,
        logIndex: 3,
      }),
    ],
  );

  const projects: Project[] = [
    makeProject(),
    makeProject({
      id: CONTRACT_B,
      erc1155Address: OWNER_B,
      totalReceived: '150',
      createdAt: '1100',
      blockNumber: '110',
    }),
    makeProject({
      id: CONTRACT_C,
      erc1155Address: OWNER_C,
      totalReceived: '10',
      createdAt: '1150',
      blockNumber: '115',
    }),
  ];

  it('keeps content registry items scoped by registry address when numeric IDs collide', () => {
    const registryA = '0x9999999999999999999999999999999999999999' as const;
    const registryB = '0x8888888888888888888888888888888888888888' as const;
    const folded = foldContentRegistry([
      makeRegisteredEvent({ contractAddress: registryA, contentId: 1n, canonicalId: 'twitter:uid:creator-a:from-a' }),
      makeRegisteredEvent({ contractAddress: registryB, contentId: 1n, canonicalId: 'twitter:uid:creator-a:from-b' }),
      { ...makeRegisteredEvent({ contractAddress: registryA, contentId: 1n }), type: 'ContentItemReleased' },
    ]);

    assert.strictEqual(folded.items.get(`${registryA}:1`)?.status, 'released');
    assert.strictEqual(folded.items.get(`${registryB}:1`)?.status, 'active');
    assert.strictEqual(folded.items.get(1n), undefined);
  });

  it('still exposes unambiguous bare content IDs for single-registry callers', () => {
    const folded = foldContentRegistry([makeRegisteredEvent({ contentId: 9n })]);

    assert.strictEqual(folded.items.get(9n)?.canonicalId, 'twitter:uid:creator-a:1');
  });

  it('resuming a content-registry fold matches folding every event at once', () => {
    const first = makeRegisteredEvent({ contentId: 1n, canonicalId: 'twitter:uid:creator-a:1', blockNumber: 10n, logIndex: 0 });
    const second = makeRegisteredEvent({ contentId: 2n, canonicalId: 'twitter:uid:creator-a:2', blockNumber: 11n, logIndex: 0 });
    const released = { ...first, type: 'ContentItemReleased' as const, blockNumber: 12n, logIndex: 1 };
    const full = foldContentRegistry([first, second, released]);
    const resumed = foldContentRegistry([released], foldContentRegistry([first, second]));
    assert.strictEqual(resumed.items.get(1n)?.status, full.items.get(1n)?.status);
    assert.strictEqual(resumed.items.get(2n)?.canonicalId, full.items.get(2n)?.canonicalId);
  });

  it('returns contract summaries for a channel with funding progress and status', () => {
    const contracts = getContractsForChannel(state, CHANNEL_A, {
      projects,
      vetoedEvents: [makeVetoedEvent()],
      now: 1500n,
    });

    assert.strictEqual(contracts.length, 3);

    const thirdParty = contracts.find((contract) => contract.contractAddress === CONTRACT_A);
    assert.ok(thirdParty);
    assert.strictEqual(thirdParty.status, 'active');
    assert.strictEqual(thirdParty.fundingProgress, 0.5);
    assert.deepStrictEqual(thirdParty.contentItems.map((item) => item.contentId.toString()), ['1']);

    const creator = contracts.find((contract) => contract.contractAddress === CONTRACT_B);
    assert.ok(creator);
    assert.strictEqual(creator.status, 'successful');
    assert.strictEqual(creator.fundingProgress, 1.5);

    const vetoed = contracts.find((contract) => contract.contractAddress === CONTRACT_C);
    assert.ok(vetoed);
    assert.strictEqual(vetoed.status, 'vetoed');
  });

  it('looks up the current owner from a canonical channel ID', () => {
    assert.strictEqual(getOwnerForCanonicalChannelId(state, CHANNEL_A), OWNER_A);
    assert.strictEqual(getOwnerForCanonicalChannelId(state, CHANNEL_B), OWNER_B);
    assert.strictEqual(getOwnerForCanonicalChannelId(state, 'twitter:uid:missing'), null);
  });

  it('updates the folded payout address after rotation', () => {
    const rotated = foldAllContentFundingEvents(
      [],
      [
        makeVerifiedEvent({
          beneficiaryId: CHANNEL_B,
          payoutAddress: OWNER_B,
        }),
        makePayoutRotatedEvent({
          beneficiaryId: CHANNEL_B,
          oldPayoutAddress: OWNER_B,
          newPayoutAddress: OWNER_C,
        }),
      ],
      [],
      [],
    );
    assert.strictEqual(getOwnerForCanonicalChannelId(rotated, CHANNEL_B), OWNER_C);
  });

  it('builds a channel overview from folded state', () => {
    const overview = getChannelOverview(state, CHANNEL_A, {
      projects,
      vetoedEvents: [makeVetoedEvent()],
      now: 1500n,
    });

    assert.strictEqual(overview.channel.state, 'beneficiary-controlled');
    assert.strictEqual(overview.channel.controlTakenAt, 1200n);
    assert.strictEqual(overview.escrow.balance, 25n);
    assert.strictEqual(overview.escrow.totalDeposited, 25n);
    assert.strictEqual(overview.contracts.length, 3);
    assert.deepStrictEqual(overview.contentItems.map((item) => item.contentId.toString()), ['1', '2', '3']);
  });

  it('folds project disavowal and withdrawal', () => {
    const folded = foldAllContentFundingEvents(
      [],
      [
        makeVerifiedEvent(),
        {
          type: 'ProjectDisavowed',
          contractAddress: '0x9999999999999999999999999999999999999998',
          beneficiaryId: CHANNEL_A,
          project: CONTRACT_A,
          owner: OWNER_A,
          blockNumber: 140n,
          blockTimestamp: 1400n,
          transactionHash: TX_HASH,
          logIndex: 3,
        },
        {
          type: 'ProjectDisavowalWithdrawn',
          contractAddress: '0x9999999999999999999999999999999999999998',
          beneficiaryId: CHANNEL_A,
          project: CONTRACT_A,
          owner: OWNER_A,
          blockNumber: 141n,
          blockTimestamp: 1410n,
          transactionHash: TX_HASH,
          logIndex: 4,
        },
        {
          type: 'ProjectDisavowed',
          contractAddress: '0x9999999999999999999999999999999999999998',
          beneficiaryId: CHANNEL_A,
          project: CONTRACT_B,
          owner: OWNER_A,
          blockNumber: 142n,
          blockTimestamp: 1420n,
          transactionHash: TX_HASH,
          logIndex: 5,
        },
      ],
      [],
      [],
    );
    assert.strictEqual(folded.beneficiaryRegistry.disavowedProjects.has(CONTRACT_A), false);
    assert.strictEqual(folded.beneficiaryRegistry.disavowedProjects.has(CONTRACT_B), true);
  });

  it('returns a released identity to verified', () => {
    const released = foldAllContentFundingEvents(
      [],
      [
        makeVerifiedEvent(),
        makeControlTakenEvent(),
        makeControlReleasedEvent(),
      ],
      [],
      [],
    );
    const overview = getChannelOverview(released, CHANNEL_A, {
      projects,
      now: 1500n,
    });
    assert.strictEqual(overview.channel.state, 'verified');
    assert.strictEqual(overview.channel.controlTakenAt, null);
  });

  it('returns content-item status with the linked contract summary', () => {
    const itemStatus = getContentItemStatus(state, 1n, {
      projects,
      now: 1500n,
    });

    assert.strictEqual(itemStatus.registrationStatus, 'active');
    assert.strictEqual(itemStatus.contentRegistryAddress, CONTENT_REGISTRY_A);
    assert.strictEqual(itemStatus.canonicalId, 'twitter:uid:creator-a:1');
    assert.strictEqual(itemStatus.contractAddress, CONTRACT_A);
    assert.ok(itemStatus.contract);
    assert.strictEqual(itemStatus.contract.status, 'active');
  });

  it('can look up content-item status by registry-scoped content ID', () => {
    const multiRegistryState = foldAllContentFundingEvents(
      [
        makeRegisteredEvent({
          contractAddress: CONTENT_REGISTRY_A,
          contentId: 1n,
          assuranceContract: CONTRACT_A,
          canonicalId: 'twitter:uid:creator-a:registry-a',
        }),
        makeRegisteredEvent({
          contractAddress: CONTENT_REGISTRY_B,
          contentId: 1n,
          assuranceContract: CONTRACT_B,
          canonicalId: 'twitter:uid:creator-a:registry-b',
          logIndex: 1,
        }),
      ],
      [],
      [],
      [makeContractCreatedEvent(), makeContractCreatedEvent({ contractAddress: CONTRACT_B, logIndex: 1 })],
    );

    assert.strictEqual(getContentItemStatus(multiRegistryState, 1n).registrationStatus, 'unregistered');

    const registryBStatus = getContentItemStatus(multiRegistryState, 1n, {
      contentRegistryAddress: CONTENT_REGISTRY_B,
    });
    assert.strictEqual(registryBStatus.registrationStatus, 'active');
    assert.strictEqual(registryBStatus.contentRegistryAddress, CONTENT_REGISTRY_B);
    assert.strictEqual(registryBStatus.canonicalId, 'twitter:uid:creator-a:registry-b');
    assert.strictEqual(registryBStatus.contractAddress, CONTRACT_B);
  });

  it('recovers canonical channel IDs from colon-separated Substack content IDs', () => {
    const substackChannelId = '0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff0';
    const substackState = foldAllContentFundingEvents(
      [
        makeRegisteredEvent({
          assuranceContract: CONTRACT_A,
          canonicalId: 'substack:smartwriter:seed-post',
        }),
      ],
      [
        makeVerifiedEvent({
          beneficiaryId: substackChannelId,
          payoutAddress: OWNER_A,
        }),
      ],
      [],
      [
        makeContractCreatedEvent({
          contractAddress: CONTRACT_A,
          channelId: substackChannelId,
        }),
      ],
    );

    const canonicalIds = buildChannelCanonicalIdMap(substackState);
    assert.strictEqual(canonicalIds.get(substackChannelId), 'substack:smartwriter');

    const overviews = getAllChannelOverviews(substackState);
    assert.strictEqual(overviews.length, 1);
    assert.strictEqual(overviews[0]?.canonicalChannelId, 'substack:smartwriter');
  });

  it('links content items to checksum-cased creator contract addresses', () => {
    const checksumContract = '0x24B3c7704709ed1491473F30393FFc93cFB0FC34' as const;
    const checksumState = foldAllContentFundingEvents(
      [
        makeRegisteredEvent({
          assuranceContract: checksumContract,
          canonicalId: 'twitter:uid:123456789:987654321',
        }),
      ],
      [
        makeVerifiedEvent({
          beneficiaryId: '0xfeed',
          payoutAddress: OWNER_A,
        }),
      ],
      [],
      [
        makeContractCreatedEvent({
          contractAddress: checksumContract,
          channelId: '0xfeed',
        }),
      ],
    );

    const contracts = getContractsForChannel(checksumState, '0xfeed');
    assert.strictEqual(contracts.length, 1);
    assert.deepStrictEqual(contracts[0]?.contentItems.map((item) => item.canonicalId), [
      'twitter:uid:123456789:987654321',
    ]);

    const canonicalIds = buildChannelCanonicalIdMap(checksumState);
    assert.strictEqual(canonicalIds.get('0xfeed'), 'twitter:uid:123456789');
  });

  it('returns an unregistered content-item status when absent', () => {
    assert.deepStrictEqual(getContentItemStatus(state, 999n), {
      contentId: 999n,
      contentRegistryAddress: null,
      registrationStatus: 'unregistered',
      canonicalId: null,
      contractAddress: null,
      contract: null,
    });
  });

  it('filters vetoable contracts to active third-party contracts within the veto window', () => {
    const vetoable = getVetoableContracts(state, CHANNEL_A, {
      projects,
      vetoedEvents: [makeVetoedEvent()],
      now: 1300n,
      vetoWindowSeconds: 200n,
    });

    assert.deepStrictEqual(vetoable.map((contract) => contract.contractAddress), [CONTRACT_A]);
    assert.deepStrictEqual(
      getVetoableContracts(state, CHANNEL_A, {
        projects,
        now: 1501n,
        vetoWindowSeconds: 300n,
      }),
      [],
    );
  });

  it('keeps the latest content attestation per attester and statement claim', () => {
    const attestations = selectLatestContentAttestations([
      {
        attester: OWNER_A,
        subjectId: '0xsubject1' as `0x${string}`,
        statementId: 'bafy-statement-new',
        topicStatementId: 'bafy-topic',
        contractAddress: CONTRACT_A,
        blockNumber: 100n,
        blockTimestamp: 1000n,
        transactionHash: TX_HASH,
        logIndex: 0,
      },
      {
        attester: OWNER_B,
        subjectId: '0xsubject1' as `0x${string}`,
        statementId: 'bafy-statement-b',
        topicStatementId: 'bafy-topic',
        contractAddress: CONTRACT_A,
        blockNumber: 105n,
        blockTimestamp: 1050n,
        transactionHash: TX_HASH,
        logIndex: 1,
      },
      {
        attester: OWNER_A,
        subjectId: '0xsubject1' as `0x${string}`,
        statementId: 'bafy-statement-new',
        topicStatementId: 'bafy-topic',
        contractAddress: CONTRACT_A,
        blockNumber: 110n,
        blockTimestamp: 1100n,
        transactionHash: TX_HASH,
        logIndex: 2,
      },
    ]);

    assert.deepStrictEqual(attestations.map(attestation => ({
      attester: attestation.attester,
      statementCid: attestation.statementCid,
      blockNumber: attestation.blockNumber,
    })), [
      { attester: OWNER_A, statementCid: 'bafy-statement-new', blockNumber: 110n },
      { attester: OWNER_B, statementCid: 'bafy-statement-b', blockNumber: 105n },
    ]);
  });

  it('filters latest content attestations to a requested attester', () => {
    const attestations = selectLatestContentAttestations([
      {
        attester: OWNER_A,
        subjectId: '0xsubject1' as `0x${string}`,
        statementId: 'bafy-statement-new',
        topicStatementId: 'bafy-topic',
        contractAddress: CONTRACT_A,
        blockNumber: 100n,
        blockTimestamp: 1000n,
        transactionHash: TX_HASH,
        logIndex: 0,
      },
      {
        attester: OWNER_A.toUpperCase() as typeof OWNER_A,
        subjectId: '0xsubject1' as `0x${string}`,
        statementId: 'bafy-statement-new',
        topicStatementId: 'bafy-topic',
        contractAddress: CONTRACT_A,
        blockNumber: 101n,
        blockTimestamp: 1010n,
        transactionHash: TX_HASH,
        logIndex: 1,
      },
      {
        attester: OWNER_B,
        subjectId: '0xsubject1' as `0x${string}`,
        statementId: 'bafy-statement-b',
        topicStatementId: 'bafy-topic',
        contractAddress: CONTRACT_A,
        blockNumber: 102n,
        blockTimestamp: 1020n,
        transactionHash: TX_HASH,
        logIndex: 2,
      },
    ], OWNER_A);

    assert.deepStrictEqual(attestations.map(attestation => ({
      attester: attestation.attester,
      statementCid: attestation.statementCid,
    })), [
      { attester: OWNER_A.toUpperCase(), statementCid: 'bafy-statement-new' },
    ]);
  });
});

describe('getStatementSupportingContent', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const ALIGNMENT = '0xaaaa0000000000000000000000000000000000aa' as const;
  const CONTENT_REGISTRY = '0xcccc0000000000000000000000000000000000cc' as const;
  const BENEFICIARY_REGISTRY = '0xdddd0000000000000000000000000000000000dd' as const;
  const BENEFICIARY_ESCROW = '0xeeee0000000000000000000000000000000000ee' as const;
  const CREATOR_FACTORY = '0xffff0000000000000000000000000000000000ff' as const;
  const ATTESTER = '0x1111111111111111111111111111111111111111' as const;
  const OTHER_ATTESTER = '0x2222222222222222222222222222222222222222' as const;

  const STATEMENT = fakeIpfsCidV1('statement-s');
  const NONINFLAMMATORY_TOPIC = fakeIpfsCidV1('noninflammatory-meta');

  const SUPPORTING_CANONICAL = 'twitter:uid:creator:supporting';
  const SUPPORT_ONLY_CANONICAL = 'twitter:uid:creator:support-only';

  function makeRegisteredRawEvent(contentId: bigint, canonicalId: string, logIndex: number): RawEventFromCache {
    const topics = encodeEventTopics({
      abi: ContentRegistryAbi,
      eventName: 'ContentItemRegistered',
      args: { contentId, assuranceContract: CONTRACT_A },
    });
    return {
      id: `${CONTENT_REGISTRY}-${contentId}`,
      contractAddress: CONTENT_REGISTRY,
      eventName: 'ContentItemRegistered',
      blockNumber: '100',
      blockTimestamp: '1000',
      transactionHash: TX_HASH,
      logIndex,
      topic0: (topics[0] as string) ?? null,
      topic1: (topics[1] as string) ?? null,
      topic2: (topics[2] as string) ?? null,
      topic3: null,
      data: encodeAbiParameters([{ type: 'string' }], [canonicalId]),
    };
  }

  function makeAttestationRawEvent(params: {
    attester: `0x${string}`;
    canonicalId: string;
    statementCid: `b${string}`;
    topicStatementCid: `b${string}`;
    blockNumber: string;
    logIndex: number;
    eventName?: 'AlignmentAttestation' | 'AlignmentRevoked';
  }): RawEventFromCache {
    const eventName = params.eventName ?? 'AlignmentAttestation';
    const topics = encodeEventTopics({
      abi: AlignmentAttestationsAbi,
      eventName,
      args: {
        attester: params.attester,
        subjectId: getContentSubjectId(params.canonicalId) as `0x${string}`,
        statementId: cidToBytes32(params.statementCid),
      },
    });
    return {
      id: `${eventName}-${params.attester}-${params.canonicalId}-${params.statementCid}-${params.blockNumber}`,
      contractAddress: ALIGNMENT,
      eventName,
      blockNumber: params.blockNumber,
      blockTimestamp: params.blockNumber,
      transactionHash: TX_HASH,
      logIndex: params.logIndex,
      topic0: (topics[0] as string) ?? null,
      topic1: (topics[1] as string) ?? null,
      topic2: (topics[2] as string) ?? null,
      topic3: (topics[3] as string) ?? null,
      data: encodeAbiParameters([{ type: 'bytes32' }], [cidToBytes32(params.topicStatementCid)]),
    };
  }

  function makeMachinery() {
    return createSDKMachinery({
      ipfsConfig: { shouldUseMock: true },
      eventCacheUrl: 'http://localhost:42069',
      contractAddresses: {
        beliefs: '0x0000000000000000000000000000000000000000',
        implications: '0x0000000000000000000000000000000000000000',
        assuranceContractFactory: '0x0000000000000000000000000000000000000000',
        erc1155Factory: '0x0000000000000000000000000000000000000000',
        delegatableNotes: '0x0000000000000000000000000000000000000000',
        noteIntent: '0x0000000000000000000000000000000000000000',
        alignmentAttestations: ALIGNMENT,
        mutableRefUpdater: '0x0000000000000000000000000000000000000000',
        trustRegistry: '0x0000000000000000000000000000000000000000',
        contentRegistry: CONTENT_REGISTRY,
        beneficiaryRegistry: BENEFICIARY_REGISTRY,
        beneficiaryEscrow: BENEFICIARY_ESCROW,
        creatorContractFactory: CREATOR_FACTORY,
      },
    });
  }

  // SUPPORTING_CANONICAL has both a support (statement=S) and a noninflammatory attestation;
  // SUPPORT_ONLY_CANONICAL has a support attestation but no noninflammatory attestation.
  let revokeNoninflammatory = false;

  function installFetch() {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = new URL(typeof input === 'string' ? input : (input as Request).url);
      const eventName = url.searchParams.get('eventName');
      const topic2 = url.searchParams.get('topic2');
      const topic3 = url.searchParams.get('topic3');

      let items: RawEventFromCache[] = [];

      if (eventName === 'ContentItemRegistered') {
        items = [
          makeRegisteredRawEvent(1n, SUPPORTING_CANONICAL, 0),
          makeRegisteredRawEvent(2n, SUPPORT_ONLY_CANONICAL, 1),
        ];
      } else if (eventName === 'AlignmentAttestation' && topic3 === cidToBytes32(STATEMENT)) {
        // Support attestations: subject=C, statement=S, topicStatement=noninflammatory-meta
        items = [
          makeAttestationRawEvent({
            attester: ATTESTER,
            canonicalId: SUPPORTING_CANONICAL,
            statementCid: STATEMENT,
            topicStatementCid: NONINFLAMMATORY_TOPIC,
            blockNumber: '200',
            logIndex: 0,
          }),
          makeAttestationRawEvent({
            attester: ATTESTER,
            canonicalId: SUPPORT_ONLY_CANONICAL,
            statementCid: STATEMENT,
            topicStatementCid: NONINFLAMMATORY_TOPIC,
            blockNumber: '201',
            logIndex: 1,
          }),
        ];
      } else if (eventName === 'AlignmentAttestation' && topic2 === getContentSubjectId(SUPPORTING_CANONICAL)) {
        // Noninflammatory attestation: subject=C, statement=topic, topicStatement=topic
        items = [
          makeAttestationRawEvent({
            attester: ATTESTER,
            canonicalId: SUPPORTING_CANONICAL,
            statementCid: NONINFLAMMATORY_TOPIC,
            topicStatementCid: NONINFLAMMATORY_TOPIC,
            blockNumber: '199',
            logIndex: 0,
          }),
        ];
      } else if (eventName === 'AlignmentAttestation' && topic2 === getContentSubjectId(SUPPORT_ONLY_CANONICAL)) {
        items = []; // no noninflammatory attestation for this content
      } else if (eventName === 'AlignmentRevoked' && revokeNoninflammatory && topic2 === getContentSubjectId(SUPPORTING_CANONICAL)) {
        items = [
          makeAttestationRawEvent({
            attester: ATTESTER,
            canonicalId: SUPPORTING_CANONICAL,
            statementCid: NONINFLAMMATORY_TOPIC,
            topicStatementCid: NONINFLAMMATORY_TOPIC,
            blockNumber: '300',
            logIndex: 0,
            eventName: 'AlignmentRevoked',
          }),
        ];
      }

      return new Response(JSON.stringify({ items }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
  }

  it('returns only content that has both a support and a noninflammatory attestation', async () => {
    installFetch();
    const results = await getStatementSupportingContent(makeMachinery(), STATEMENT, {
      noninflammatoryTopicCid: NONINFLAMMATORY_TOPIC,
    });

    assert.strictEqual(results.length, 1);
    const record = results[0]!;
    assert.strictEqual(record.contentItem.canonicalId, SUPPORTING_CANONICAL);
    assert.strictEqual(record.supportAttestations.length, 1);
    assert.strictEqual(record.supportAttestations[0]?.statementCid, STATEMENT);
    assert.strictEqual(record.noninflammatoryAttestations.length, 1);
    assert.strictEqual(record.noninflammatoryAttestations[0]?.statementCid, NONINFLAMMATORY_TOPIC);
  });

  it('drops a noninflammatory attestation that was later revoked', async () => {
    installFetch();
    revokeNoninflammatory = true;
    try {
      const results = await getStatementSupportingContent(makeMachinery(), STATEMENT, {
        noninflammatoryTopicCid: NONINFLAMMATORY_TOPIC,
      });
      // Without a live noninflammatory attestation the item is no longer listed.
      assert.strictEqual(results.length, 0);
      // Its only subject-level attestation was revoked, so it no longer reads as attested.
      assert.strictEqual(await getContentAttestation(makeMachinery(), SUPPORTING_CANONICAL), null);
    } finally {
      revokeNoninflammatory = false;
    }
  });

  it('drops content whose support attestation comes from an untrusted attester', async () => {
    installFetch();
    const results = await getStatementSupportingContent(makeMachinery(), STATEMENT, {
      noninflammatoryTopicCid: NONINFLAMMATORY_TOPIC,
      trustedAttesters: [OTHER_ATTESTER],
    });
    assert.strictEqual(results.length, 0);
  });

  it('returns empty when alignmentAttestations is not configured', async () => {
    installFetch();
    const machinery = makeMachinery();
    machinery.contractAddresses = { ...machinery.contractAddresses!, alignmentAttestations: undefined as unknown as `0x${string}` };
    const results = await getStatementSupportingContent(machinery, STATEMENT, {
      noninflammatoryTopicCid: NONINFLAMMATORY_TOPIC,
    });
    assert.strictEqual(results.length, 0);
  });
});
