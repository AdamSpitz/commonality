/**
 * Content-funding fake data generation.
 *
 * Creates a set of realistic content-funding scenarios across three channels:
 *   1. An unclaimed Twitter channel with a fan-created third-party contract.
 *   2. A verified YouTube channel with a creator contract.
 *   3. A creator-controlled Substack channel with both a creator contract and a
 *      third-party contract (eligible for veto).
 *
 * Run after the core simulation so the same users can act as supporters/buyers.
 */

import {
  createPublicClient,
  keccak256,
  parseEther,
  toBytes,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { BeneficiaryRegistryAbi } from '../indexer/abis/BeneficiaryRegistryAbi.js';
import { CreatorAssuranceContractFactoryAbi } from '../indexer/abis/CreatorAssuranceContractFactoryAbi.js';
import { AlignmentAttestationsAbi, AssuranceContractAbi, PublishedDataAbi } from '@commonality/sdk/abis';
import {
  addMaterializedContent,
  createMaterializedContentTokens,
  createProspectiveRound,
  hashCanonicalId,
} from '@commonality/sdk/content-funding';
import { buildCanonicalContentId } from '@commonality/sdk/content-identity';
import { attestAlignment, PROJECT_ALIGNMENT_TOPIC, toSubjectId } from '@commonality/sdk/fundingportals';
import { type IpfsCidV1, type WriteClients } from '@commonality/sdk/utils';
import { createIPFSConfigInNodeJSFromTheUsualEnvVars } from '@commonality/sdk/node';
import { createSDKMachinery } from '@commonality/sdk/machinery';
import { createDefaultDocumentStore, createDisplayableDocument } from '@commonality/sdk/displayable-documents';
import { RPC_URL } from './loadEnv.js';
import type { User } from './types.js';
import { parsePaymentTokenUnits } from './paymentTokenUnits.js';
import { createSeedClients } from './seedRpc.js';

const erc20ApproveAbi = [
  {
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    name: 'approve',
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;

// ---------------------------------------------------------------------------
// Local chain definition (mirrors runSimulation.ts)
// ---------------------------------------------------------------------------

const hardhat = {
  id: 31337,
  name: 'Hardhat',
  network: 'hardhat',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: ['http://localhost:8545'] },
    public: { http: ['http://localhost:8545'] },
  },
} as const;

// Well-known Hardhat account #0 private key — used as the trusted verifier
// in local deployments. The deploy script sets this address as the
// BeneficiaryVerifier's trustedVerifier.
const HARDHAT_DEPLOYER_PRIVATE_KEY: Hex =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createClients(privateKey: `0x${string}`) {
  return createSeedClients(privateKey, RPC_URL);
}

/** Compute the content-item ID the factory will use for a given canonical pair. */
function computeContentId(channelCanonicalId: string, contentSuffix: string): bigint {
  return BigInt(hashCanonicalId(buildCanonicalContentId(channelCanonicalId, contentSuffix)));
}

/** keccak256 of the channel canonical ID string — used as the on-chain bytes32 channelId. */
function channelIdBytes(channelCanonicalId: string): Hex {
  return keccak256(toBytes(channelCanonicalId));
}

async function waitForTx(
  publicClient: ReturnType<typeof createPublicClient>,
  hash: Hex,
) {
  return publicClient.waitForTransactionReceipt({ hash });
}

function readableChannelName(channelCanonicalId: string): string {
  switch (channelCanonicalId) {
    case 'twitter:uid:111111111': return '@civicbuilder';
    case 'youtube:channel:UCaaaaaaaaaaaaaaaaaaaaaaaa': return 'Practical Policy Lab';
    case 'substack:smartwriter': return 'Smart Writer';
    case 'substack:commontable': return 'Common Table';
    default: return channelCanonicalId;
  }
}

/** Same plank the Riverside garden project aligns to — so a cause that includes
 *  `local-food-systems` shows both the LazyGiving project and this content contract. */
export const SEED_CONTENT_ALIGNMENT_REF = {
  collectionId: 'fundable-projects',
  groupId: 'local-community',
  statementId: 'local-food-systems',
} as const;

const TWITTER_CHANNEL = 'twitter:uid:111111111';
const TWITTER_SUFFIXES = ['1000000000000000001', '1000000000000000002'] as const;

/** Canonical IDs that receive a seed content attestation. The Twitter contract
 *  has two posts; only the first is attested so the cause board can show 1 of 2. */
export function seedMixedContentAlignmentCanonicalIds(): string[] {
  return [buildCanonicalContentId(TWITTER_CHANNEL, TWITTER_SUFFIXES[0])];
}

export function buildContractMetadata(
  channelCanonicalId: string,
  contentSuffixes: string[],
  isThirdParty: boolean,
) {
  return {
    name: `${readableChannelName(channelCanonicalId)} ${isThirdParty ? 'fan-backed' : 'creator'} content fund`,
    description: `Seed content-funding contract for ${readableChannelName(channelCanonicalId)}.`,
    channelCanonicalId,
    creatorDisplayName: readableChannelName(channelCanonicalId),
    contractType: isThirdParty ? 'third-party' : 'creator',
    contentSuffixes,
  };
}

async function publishContractMetadata(
  clients: ReturnType<typeof createClients>,
  publishedDataAddress: `0x${string}` | undefined,
  channelCanonicalId: string,
  contentSuffixes: string[],
  isThirdParty: boolean,
): Promise<string> {
  const ipfsConfig = createIPFSConfigInNodeJSFromTheUsualEnvVars();
  const metadata = buildContractMetadata(channelCanonicalId, contentSuffixes, isThirdParty);
  const store = createDefaultDocumentStore(createSDKMachinery({ ipfsConfig }), {
    clients: clients as WriteClients,
    ...(publishedDataAddress
      ? { publishedDataContract: { address: publishedDataAddress, abi: PublishedDataAbi } }
      : {}),
  });

  const publication = await store.publish(createDisplayableDocument({
    format: 'markdown-restricted',
    content: metadata.description,
    extras: {
      statementType: 'content-funding-contract-metadata',
      ...metadata,
    },
  }));
  return publication.cid;
}

// ---------------------------------------------------------------------------
// Scenario helpers
// ---------------------------------------------------------------------------

/**
 * Sign a channel-claim proof as EIP-712 typed data, matching the on-chain
 * BeneficiaryVerifier contract's domain.
 */
async function signClaimProof(
  verifierPrivateKey: Hex,
  beneficiaryVerifierAddress: `0x${string}`,
  chainId: number,
  channelId: Hex,
  claimant: `0x${string}`,
  nonce: Hex,
  deadline: bigint,
  proofHash: Hex,
): Promise<Hex> {
  const verifierAccount = privateKeyToAccount(verifierPrivateKey);
  return verifierAccount.signTypedData({
    domain: {
      name: 'BeneficiaryVerifier',
      version: '1',
      chainId,
      verifyingContract: beneficiaryVerifierAddress,
    },
    types: {
      BeneficiaryClaim: [
        { name: 'beneficiaryId', type: 'bytes32' },
        { name: 'namespaceHash', type: 'bytes32' },
        { name: 'claimant', type: 'address' },
        { name: 'nonce', type: 'bytes32' },
        { name: 'deadline', type: 'uint256' },
        { name: 'proofHash', type: 'bytes32' },
      ],
    },
    primaryType: 'BeneficiaryClaim',
    message: { beneficiaryId: channelId, namespaceHash: `0x${'00'.repeat(32)}`, claimant, nonce, deadline, proofHash },
  });
}

/** Verify a channel so that a user becomes its on-chain owner. */
async function verifyBeneficiary(
  clients: ReturnType<typeof createClients>,
  registryAddress: `0x${string}`,
  verifierAddress: `0x${string}`,
  channelCanonicalId: string,
) {
  const chId = channelIdBytes(channelCanonicalId);
  const latestBlock = await clients.publicClient.getBlock();
  // Deadline 1 hour from the local chain's current time.
  const deadline = latestBlock.timestamp + 3600n;
  // Random nonce — just needs to be unused.
  const nonce = keccak256(toBytes(`nonce-${channelCanonicalId}-${latestBlock.timestamp}-${Date.now()}`));

  const proofHash = keccak256(toBytes(`seed-public-proof:${channelCanonicalId}:${nonce}`));
  const signature = await signClaimProof(
    HARDHAT_DEPLOYER_PRIVATE_KEY,
    verifierAddress,
    hardhat.id,
    chId,
    clients.account as `0x${string}`,
    nonce,
    deadline,
    proofHash,
  );

  const hash = await clients.walletClient.writeContract({
    address: registryAddress,
    abi: BeneficiaryRegistryAbi,
    functionName: 'verifyBeneficiary',
    args: [chId, clients.account, nonce, deadline, proofHash, signature],
    chain: hardhat,
    account: clients.walletClient.account!,
  });
  await waitForTx(clients.publicClient, hash);
  console.log(`  ✓ Channel verified: ${channelCanonicalId} → owner ${clients.account}`);
}

/** Take creator control of a verified channel. */
async function takeBeneficiaryControl(
  clients: ReturnType<typeof createClients>,
  registryAddress: `0x${string}`,
  channelCanonicalId: string,
) {
  const chId = channelIdBytes(channelCanonicalId);
  const hash = await clients.walletClient.writeContract({
    address: registryAddress,
    abi: BeneficiaryRegistryAbi,
    functionName: 'takeBeneficiaryControl',
    args: [chId],
    chain: hardhat,
    account: clients.walletClient.account!,
  });
  await waitForTx(clients.publicClient, hash);
  console.log(`  ✓ Creator control taken: ${channelCanonicalId}`);
}

interface CreateContractParams {
  factoryAddress: `0x${string}`;
  channelCanonicalId: string;
  contentSuffixes: string[];
  supplies: bigint[];
  prices: bigint[];
  threshold: bigint;
  deadlineSecs: bigint;
  isThirdParty: boolean;
  /** Content indices to purchase in the same tx (required for third-party contracts). */
  initialPurchaseIndices?: bigint[];
  initialPurchaseCounts?: bigint[];
  publishedDataAddress?: `0x${string}`;
}

/**
 * Call CreatorAssuranceContractFactory's creator/third-party entry point and return the new
 * assurance contract address (read from the CreatorContractCreated event).
 */
async function createCreatorContract(
  clients: ReturnType<typeof createClients>,
  params: CreateContractParams,
): Promise<`0x${string}`> {
  const {
    factoryAddress,
    channelCanonicalId,
    contentSuffixes,
    supplies,
    prices,
    threshold,
    deadlineSecs,
    isThirdParty,
    initialPurchaseIndices = [],
    initialPurchaseCounts = [],
    publishedDataAddress,
  } = params;

  const chId = channelIdBytes(channelCanonicalId);

  // Compute initial purchase value.
  let initialPurchaseValue = 0n;
  for (let i = 0; i < initialPurchaseIndices.length; i++) {
    const idx = Number(initialPurchaseIndices[i]);
    if (prices[idx] === undefined) throw new Error(`Invalid initial purchase content index: ${idx}`);
    initialPurchaseValue += prices[idx] * initialPurchaseCounts[i];
  }

  const paymentToken = process.env.PAYMENT_TOKEN_ADDRESS as `0x${string}` | undefined;
  if (!paymentToken) throw new Error('PAYMENT_TOKEN_ADDRESS is required to create a content-funding contract');

  if (initialPurchaseValue > 0n) {
    const approvalHash = await clients.walletClient.writeContract({
      address: paymentToken,
      abi: erc20ApproveAbi,
      functionName: 'approve',
      args: [factoryAddress, initialPurchaseValue],
      chain: hardhat,
      account: clients.walletClient.account!,
    });
    await waitForTx(clients.publicClient, approvalHash);
  }

  const metadataCid = await publishContractMetadata(clients, publishedDataAddress, channelCanonicalId, contentSuffixes, isThirdParty);

  const createHash = await clients.walletClient.writeContract({
    address: factoryAddress,
    abi: CreatorAssuranceContractFactoryAbi,
    functionName: isThirdParty ? 'createThirdPartyContract' : 'createCreatorContract',
    args: [{
      channelId: chId,
      channelCanonicalId,
      contentSuffixes,
      supplies,
      prices,
      threshold,
      deadline: deadlineSecs,
      metadataCid,
      erc1155MetadataUri: `ipfs://${metadataCid}/{id}.json`,
      erc1155ContractUri: `ipfs://${metadataCid}`,
      initialPurchaseIndices,
      initialPurchaseCounts,
      paymentToken,
    }],
    chain: hardhat,
    account: clients.walletClient.account!,
  });

  const receipt = await waitForTx(clients.publicClient, createHash);

  // Parse the CreatorContractCreated event to extract the new contract address.
  for (const log of receipt.logs) {
    try {
      // Topic[0] = keccak256("CreatorContractCreated(address,bytes32,address,bool)")
      const eventSig = keccak256(
        toBytes('CreatorContractCreatedV2(address,bytes32,address,bool,address)'),
      );
      if (log.topics[0] === eventSig) {
        // contractAddress is indexed (topics[1]) — strip leading zeros.
        const contractAddress = `0x${log.topics[1]!.slice(26)}` as `0x${string}`;
        console.log(`  ✓ Creator contract deployed: ${contractAddress} (${isThirdParty ? 'third-party' : 'creator'})`);
        return contractAddress;
      }
    } catch {
      // Skip malformed logs.
    }
  }

  throw new Error(`CreatorContractCreatedV2 event not found in tx ${createHash}`);
}

/** Buy tokens on a creator assurance contract. */
async function buyTokens(
  clients: ReturnType<typeof createClients>,
  contractAddress: `0x${string}`,
  erc1155Address: `0x${string}`,
  tokenIds: bigint[],
  counts: bigint[],
  prices: bigint[],
) {
  const totalCost = tokenIds.reduce(
    (acc, _id, i) => acc + prices[i] * counts[i],
    0n,
  );

  const paymentToken = await clients.publicClient.readContract({
    address: contractAddress,
    abi: AssuranceContractAbi,
    functionName: 'paymentToken',
    args: [],
  }) as `0x${string}`;

  const approvalHash = await clients.walletClient.writeContract({
    address: paymentToken,
    abi: erc20ApproveAbi,
    functionName: 'approve',
    args: [contractAddress, totalCost],
    chain: hardhat,
    account: clients.walletClient.account!,
  });
  await waitForTx(clients.publicClient, approvalHash);

  const hash = await clients.walletClient.writeContract({
    address: contractAddress,
    abi: AssuranceContractAbi,
    functionName: 'buyERC1155',
    args: [clients.account, erc1155Address, tokenIds, counts, '0x' as Hex],
    chain: hardhat,
    account: clients.walletClient.account!,
  });
  await waitForTx(clients.publicClient, hash);
  console.log(`  ✓ Tokens purchased: ${tokenIds.map((id, i) => `${counts[i]}x #${id}`).join(', ')} from ${contractAddress}`);
}

/**
 * Read the contractERC1155 mapping from the factory to find the ERC-1155
 * token address for a given assurance contract.
 */
async function getERC1155Address(
  publicClient: ReturnType<typeof createPublicClient>,
  factoryAddress: `0x${string}`,
  contractAddress: `0x${string}`,
): Promise<`0x${string}`> {
  return publicClient.readContract({
    address: factoryAddress,
    abi: CreatorAssuranceContractFactoryAbi,
    functionName: 'contractERC1155',
    args: [contractAddress],
  }) as Promise<`0x${string}`>;
}

async function fundIfNeeded(
  from: ReturnType<typeof createClients>,
  to: `0x${string}`,
  amount = parseEther('1'),
) {
  const balance = await from.publicClient.getBalance({ address: to });
  if (balance >= parseEther('0.05')) return;
  const hash = await from.walletClient.sendTransaction({
    to,
    value: amount,
    chain: hardhat,
    account: from.walletClient.account!,
  });
  await waitForTx(from.publicClient, hash);
}

async function attestContentToPlank(
  attesterKey: Hex,
  alignmentAttestations: `0x${string}`,
  canonicalContentId: string,
  statementCid: IpfsCidV1,
) {
  const clients = createClients(attesterKey);
  const hash = await attestAlignment(
    clients as WriteClients,
    { address: alignmentAttestations, abi: AlignmentAttestationsAbi },
    hashCanonicalId(canonicalContentId),
    statementCid,
    PROJECT_ALIGNMENT_TOPIC,
  );
  await clients.publicClient.waitForTransactionReceipt({ hash });
  console.log(`  ✓ Content attested to plank: ${canonicalContentId}`);
}

/**
 * Point the mixed Twitter batch at a cause plank. Idempotent.
 *
 * Call this *after* the Commonality roster CID is finalized. Creating
 * contracts first (or retrying a half-seeded chain) can otherwise leave
 * content vouches on an older statement CID than the published roster.
 */
export async function attestSeedMixedContentToPlank(
  alignmentAttestations: `0x${string}`,
  statementCid: IpfsCidV1,
  attesterPrivateKey: Hex,
): Promise<void> {
  for (const canonicalId of seedMixedContentAlignmentCanonicalIds()) {
    await attestContentToPlank(
      attesterPrivateKey,
      alignmentAttestations,
      canonicalId,
      statementCid,
    );
  }
  console.log(
    `  Mixed alignment: ${seedMixedContentAlignmentCanonicalIds().length} of ${TWITTER_SUFFIXES.length} posts attested to plank ${statementCid}.`,
  );
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export interface ContentFundingAddresses {
  beneficiaryRegistry: `0x${string}`;
  beneficiaryVerifier: `0x${string}`;
  creatorContractFactory: `0x${string}`;
  prospectiveContentRoundFactory?: `0x${string}`;
  publishedData?: `0x${string}`;
  alignmentAttestations?: `0x${string}`;
}

export interface ContentFundingAlignmentSeed {
  statementCid: IpfsCidV1;
  /** Defaults to `CONTENT_ATTESTER_PRIVATE_KEY` so the cause-board trust filter
   *  (VITE_DEFAULT_TRUSTED_CONTENT_ATTESTERS) accepts the attestation. */
  attesterPrivateKey?: Hex;
}

/**
 * Generate content-funding blockchain state for all three scenario types.
 * Requires the services to be running and the content-funding contracts deployed.
 */
export async function generateContentFundingScenarios(
  addresses: ContentFundingAddresses,
  users: User[],
  alignment?: ContentFundingAlignmentSeed,
): Promise<void> {
  console.log('\n=== Generating Content-Funding Scenarios ===\n');

  if (users.length < 4) {
    console.warn('  Need at least 4 users for content-funding scenarios — skipping.');
    return;
  }

  const { beneficiaryRegistry, beneficiaryVerifier, creatorContractFactory, publishedData } = addresses;

  // Assign roles. Use later users so they don't clash with the primary hardhat
  // account (index 0) used as the funder in the main simulation.
  const fanUser = users[1];       // Creates the third-party contract on the unclaimed channel.
  const creatorUser = users[2];   // Owns the verified and creator-controlled channels.
  const buyerA = users[3];
  const buyerB = users.length > 4 ? users[4] : users[0];

  const fanClients = createClients(fanUser.privateKey);
  const creatorClients = createClients(creatorUser.privateKey);
  const buyerAClients = createClients(buyerA.privateKey);
  const buyerBClients = createClients(buyerB.privateKey);

  const latestBlock = await fanClients.publicClient.getBlock();
  const creatorDeadline = latestBlock.timestamp + 30n * 24n * 3600n;
  const thirdPartyMaxDuration = await fanClients.publicClient.readContract({
    address: creatorContractFactory,
    abi: CreatorAssuranceContractFactoryAbi,
    functionName: 'thirdPartyMaxDuration',
    args: [],
  }) as bigint;
  const thirdPartyDeadline = latestBlock.timestamp + thirdPartyMaxDuration;

  // -------------------------------------------------------------------------
  // Scenario 1: Unclaimed Twitter channel
  //   A fan creates a third-party contract for a creator who hasn't claimed yet.
  //   Funds are routed to the BeneficiaryEscrow.
  // -------------------------------------------------------------------------
  console.log('--- Scenario 1: Unclaimed Twitter channel ---');
  {
    const channelCanonicalId = TWITTER_CHANNEL;
    const contentSuffixes = [...TWITTER_SUFFIXES];
    const supplies = [100n, 100n];
    const tokenPrice = parsePaymentTokenUnits('0.01');
    const prices = [tokenPrice, tokenPrice];
    const threshold = parsePaymentTokenUnits('2'); // 200 tokens × 0.01 payment tokens

    const contractAddress = await createCreatorContract(fanClients, {
      factoryAddress: creatorContractFactory,
      channelCanonicalId,
      contentSuffixes,
      supplies,
      prices,
      threshold,
      deadlineSecs: thirdPartyDeadline,
      isThirdParty: true,
      initialPurchaseIndices: [0n],
      initialPurchaseCounts: [1n],
      publishedDataAddress: publishedData,
    });

    // Additional buyers purchase tokens.
    const erc1155 = await getERC1155Address(buyerAClients.publicClient, creatorContractFactory, contractAddress);
    const firstContentId = computeContentId(channelCanonicalId, contentSuffixes[0]);
    const secondContentId = computeContentId(channelCanonicalId, contentSuffixes[1]);

    await buyTokens(buyerAClients, contractAddress, erc1155, [firstContentId], [5n], [tokenPrice]);
    await buyTokens(buyerBClients, contractAddress, erc1155, [firstContentId, secondContentId], [3n, 2n], [tokenPrice, tokenPrice]);

    const attesterKey = (alignment?.attesterPrivateKey
      ?? process.env.CONTENT_ATTESTER_PRIVATE_KEY
      ?? users[0]?.privateKey) as Hex | undefined;
    if (alignment && addresses.alignmentAttestations && attesterKey) {
      const attester = createClients(attesterKey);
      await fundIfNeeded(fanClients, attester.account);
      await attestSeedMixedContentToPlank(
        addresses.alignmentAttestations,
        alignment.statementCid,
        attesterKey,
      );
    } else if (alignment) {
      console.warn('  Alignment seed requested but no attester key is available — skipping content attestations.');
    }

    console.log(`  Channel ${channelCanonicalId}: unclaimed, 1 contract, buyers have purchased tokens.\n`);
  }

  // -------------------------------------------------------------------------
  // Scenario 2: Verified YouTube channel
  //   The creator verifies ownership and creates their own contract.
  //   Funds are routed directly to the creator (not escrow).
  // -------------------------------------------------------------------------
  console.log('--- Scenario 2: Verified YouTube channel ---');
  {
    const channelCanonicalId = 'youtube:channel:UCaaaaaaaaaaaaaaaaaaaaaaaa';
    const contentSuffixes = ['dQw4w9WgXcQ']; // YouTube video ID format
    const supplies = [200n];
    const tokenPrice = parsePaymentTokenUnits('0.005');
    const prices = [tokenPrice];
    const threshold = parsePaymentTokenUnits('0.5');

    await verifyBeneficiary(creatorClients, beneficiaryRegistry, beneficiaryVerifier, channelCanonicalId);

    const contractAddress = await createCreatorContract(creatorClients, {
      factoryAddress: creatorContractFactory,
      channelCanonicalId,
      contentSuffixes,
      supplies,
      prices,
      threshold,
      deadlineSecs: creatorDeadline,
      isThirdParty: false,
      initialPurchaseIndices: [],
      initialPurchaseCounts: [],
      publishedDataAddress: publishedData,
    });

    const erc1155 = await getERC1155Address(buyerAClients.publicClient, creatorContractFactory, contractAddress);
    const contentId = computeContentId(channelCanonicalId, contentSuffixes[0]);

    await buyTokens(buyerAClients, contractAddress, erc1155, [contentId], [10n], [tokenPrice]);
    await buyTokens(fanClients, contractAddress, erc1155, [contentId], [4n], [tokenPrice]);

    console.log(`  Channel ${channelCanonicalId}: verified, 1 creator contract, buyers have purchased tokens.\n`);
  }

  // -------------------------------------------------------------------------
  // Scenario 3: Creator-controlled Substack channel
  //   Creator verifies the channel. While it's still Verified (not yet
  //   CreatorControlled) a fan creates a third-party contract. Then the
  //   creator creates their own contract and takes control, which starts the
  //   7-day veto window for the pre-existing third-party contract.
  //
  //   Note: third-party contracts may only be created on Unclaimed or Verified
  //   channels, not on CreatorControlled ones — so the fan must act before the
  //   creator calls takeBeneficiaryControl().
  // -------------------------------------------------------------------------
  console.log('--- Scenario 3: Creator-controlled Substack channel ---');
  {
    const channelCanonicalId = 'substack:smartwriter';
    const creatorSuffixes = ['my-first-big-piece'];
    const creatorSupplies = [150n];
    const creatorPrice = parsePaymentTokenUnits('0.008');
    const creatorPrices = [creatorPrice];
    const creatorThreshold = parsePaymentTokenUnits('1');

    const thirdPartySuffixes = ['an-older-post'];
    const thirdPartySupplies = [50n];
    const thirdPartyPrice = parsePaymentTokenUnits('0.02');
    const thirdPartyPrices = [thirdPartyPrice];
    // threshold > initialPurchaseValue (verified channel requires this).
    // initialPurchaseValue = 1 × 0.02 payment tokens; threshold = 0.5 > 0.02 ✓
    const thirdPartyThreshold = parsePaymentTokenUnits('0.5');

    // Step 1: Verify the channel — it's now Verified (not CreatorControlled).
    await verifyBeneficiary(creatorClients, beneficiaryRegistry, beneficiaryVerifier, channelCanonicalId);

    // Step 2: Fan creates a third-party contract while channel is still Verified.
    const thirdPartyContract = await createCreatorContract(fanClients, {
      factoryAddress: creatorContractFactory,
      channelCanonicalId,
      contentSuffixes: thirdPartySuffixes,
      supplies: thirdPartySupplies,
      prices: thirdPartyPrices,
      threshold: thirdPartyThreshold,
      deadlineSecs: thirdPartyDeadline,
      isThirdParty: true,
      initialPurchaseIndices: [0n],
      initialPurchaseCounts: [1n],
      publishedDataAddress: publishedData,
    });

    const thirdPartyERC1155 = await getERC1155Address(
      buyerBClients.publicClient,
      creatorContractFactory,
      thirdPartyContract,
    );
    const thirdPartyContentId = computeContentId(channelCanonicalId, thirdPartySuffixes[0]);
    await buyTokens(buyerBClients, thirdPartyContract, thirdPartyERC1155, [thirdPartyContentId], [2n], [thirdPartyPrice]);

    // Step 3: Creator creates their own contract (also while channel is Verified).
    const creatorContract = await createCreatorContract(creatorClients, {
      factoryAddress: creatorContractFactory,
      channelCanonicalId,
      contentSuffixes: creatorSuffixes,
      supplies: creatorSupplies,
      prices: creatorPrices,
      threshold: creatorThreshold,
      deadlineSecs: creatorDeadline,
      isThirdParty: false,
      initialPurchaseIndices: [],
      initialPurchaseCounts: [],
      publishedDataAddress: publishedData,
    });

    const creatorERC1155 = await getERC1155Address(
      buyerAClients.publicClient,
      creatorContractFactory,
      creatorContract,
    );
    const creatorContentId = computeContentId(channelCanonicalId, creatorSuffixes[0]);
    await buyTokens(buyerAClients, creatorContract, creatorERC1155, [creatorContentId], [6n], [creatorPrice]);

    // Step 4: Creator takes control — starts the 7-day veto window for the
    // third-party contract created above.
    await takeBeneficiaryControl(creatorClients, beneficiaryRegistry, channelCanonicalId);

    console.log(`  Channel ${channelCanonicalId}: creator-controlled, 1 creator + 1 vetoable third-party contract.\n`);
  }

  await generateProspectiveContentRoundScenarios(addresses, users, alignment);

  console.log('=== Content-Funding Scenarios Complete ===\n');
}

const COMMON_TABLE_CHANNEL = 'substack:commontable';
const COMMON_TABLE_SUFFIXES = ['warming-centre-dispatch', 'unattested-draft'] as const;

/** Mixed attested/unattested essays for the Christianity cause board. */
export function seedChristianContentAlignmentCanonicalIds(): string[] {
  return [buildCanonicalContentId(COMMON_TABLE_CHANNEL, COMMON_TABLE_SUFFIXES[0])];
}

/**
 * A creator-owned Substack fund aligned to a Christianity plank.
 * Uses a dedicated channel so it can be added to an already-seeded chain.
 */
export async function generateChristianContentScenario(
  addresses: ContentFundingAddresses,
  users: Array<{ privateKey: `0x${string}` }>,
  alignment?: ContentFundingAlignmentSeed,
): Promise<void> {
  if (users.length < 5) {
    console.warn('  Need at least 5 users for the Christianity content contract — skipping.');
    return;
  }
  const creator = createClients(users[2]!.privateKey);
  const buyer = createClients(users[4]!.privateKey);
  const latestBlock = await creator.publicClient.getBlock();
  const deadline = latestBlock.timestamp + 30n * 24n * 3600n;
  const tokenPrice = parsePaymentTokenUnits('0.01');
  const suffixes = [...COMMON_TABLE_SUFFIXES];

  console.log('\n--- Christianity: Common Table essay fund ---');
  try {
    await verifyBeneficiary(creator, addresses.beneficiaryRegistry, addresses.beneficiaryVerifier, COMMON_TABLE_CHANNEL);
    await takeBeneficiaryControl(creator, addresses.beneficiaryRegistry, COMMON_TABLE_CHANNEL);
  } catch (error) {
    console.warn('  Common Table channel already verified (or verify failed):', error instanceof Error ? error.message : error);
  }

  const contractAddress = await createCreatorContract(creator, {
    factoryAddress: addresses.creatorContractFactory,
    channelCanonicalId: COMMON_TABLE_CHANNEL,
    contentSuffixes: suffixes,
    supplies: [100n, 100n],
    prices: [tokenPrice, tokenPrice],
    threshold: parsePaymentTokenUnits('1'),
    deadlineSecs: deadline,
    isThirdParty: false,
    publishedDataAddress: addresses.publishedData,
  });

  const erc1155 = await getERC1155Address(buyer.publicClient, addresses.creatorContractFactory, contractAddress);
  const contentId = computeContentId(COMMON_TABLE_CHANNEL, suffixes[0]);
  await buyTokens(buyer, contractAddress, erc1155, [contentId], [4n], [tokenPrice]);

  if (alignment && addresses.alignmentAttestations) {
    const attesterKey = alignment.attesterPrivateKey
      ?? (process.env.CONTENT_ATTESTER_PRIVATE_KEY as Hex | undefined)
      ?? users[0]!.privateKey;
    for (const canonicalId of seedChristianContentAlignmentCanonicalIds()) {
      await attestContentToPlank(
        attesterKey,
        addresses.alignmentAttestations,
        canonicalId,
        alignment.statementCid,
      );
    }
  }
  console.log(`  ✓ Common Table content contract ${contractAddress} (1 of 2 posts attested)`);
}

export function buildProspectiveRoundMetadata(
  channelCanonicalId: string,
  kind: 'open' | 'materialized',
) {
  const name = kind === 'open'
    ? `${readableChannelName(channelCanonicalId)} upcoming series`
    : `${readableChannelName(channelCanonicalId)} fulfilled series`;
  return {
    name,
    description: kind === 'open'
      ? `Seed prospective content round (still open) for ${readableChannelName(channelCanonicalId)}.`
      : `Seed prospective content round that already succeeded and materialized for ${readableChannelName(channelCanonicalId)}.`,
    channelCanonicalId,
    creatorDisplayName: readableChannelName(channelCanonicalId),
    contractType: 'prospective-round',
    roundStatus: kind,
  };
}

async function publishProspectiveRoundMetadata(
  clients: ReturnType<typeof createClients>,
  publishedDataAddress: `0x${string}` | undefined,
  channelCanonicalId: string,
  kind: 'open' | 'materialized',
): Promise<string> {
  const ipfsConfig = createIPFSConfigInNodeJSFromTheUsualEnvVars();
  const metadata = buildProspectiveRoundMetadata(channelCanonicalId, kind);
  const store = createDefaultDocumentStore(createSDKMachinery({ ipfsConfig }), {
    clients: clients as WriteClients,
    ...(publishedDataAddress
      ? { publishedDataContract: { address: publishedDataAddress, abi: PublishedDataAbi } }
      : {}),
  });
  const publication = await store.publish(createDisplayableDocument({
    format: 'markdown-restricted',
    content: metadata.description,
    extras: {
      statementType: 'prospective-content-round-metadata',
      ...metadata,
    },
  }));
  return publication.cid;
}

const MATERIALIZED_SUBSTACK_SUFFIX = 'civic-garden-explainer';

export function seedMaterializedContentCanonicalId(): string {
  return `substack:smartwriter/${MATERIALIZED_SUBSTACK_SUFFIX}`;
}

/**
 * Deterministic prospective / materialized rounds on already-verified seed channels.
 * The open YouTube round is vouched as a project so Commonality lists it before
 * any posts exist. The Substack round succeeds, materializes one post, and
 * attests that post to the same local-food-systems plank.
 */
export async function generateProspectiveContentRoundScenarios(
  addresses: ContentFundingAddresses,
  users: User[],
  alignment?: ContentFundingAlignmentSeed,
): Promise<void> {
  const factory = addresses.prospectiveContentRoundFactory;
  if (!factory) {
    console.warn('  Prospective content round factory not configured — skipping prospective/materialized rounds.');
    return;
  }
  {
    const factoryCode = await createClients(users[2].privateKey).publicClient.getCode({ address: factory });
    if (!factoryCode || factoryCode === '0x') {
      console.warn(
        `  Prospective content round factory ${factory} has no bytecode — skipping prospective/materialized rounds. Redeploy with ./scripts/deploy-contracts.sh localhost.`,
      );
      return;
    }
  }
  if (users.length < 4) {
    console.warn('  Need at least 4 users for prospective content rounds — skipping.');
    return;
  }

  const creatorUser = users[2];
  const buyerA = users[3];
  const creatorClients = createClients(creatorUser.privateKey);
  const buyerAClients = createClients(buyerA.privateKey);
  const latestBlock = await creatorClients.publicClient.getBlock();
  const deadline = latestBlock.timestamp + 30n * 24n * 3600n;

  console.log('--- Scenario 4: Open prospective YouTube round ---');
  {
    const channelCanonicalId = 'youtube:channel:UCaaaaaaaaaaaaaaaaaaaaaaaa';
    const tokenPrice = parsePaymentTokenUnits('0.01');
    const threshold = parsePaymentTokenUnits('10');
    const metadataCid = await publishProspectiveRoundMetadata(
      creatorClients,
      addresses.publishedData,
      channelCanonicalId,
      'open',
    );
    const created = await createProspectiveRound(creatorClients as WriteClients, factory, {
      channelCanonicalId,
      tokenId: 0n,
      supply: 200n,
      price: tokenPrice,
      threshold,
      deadline,
      metadataCid,
      receiptMetadataUri: `ipfs://${metadataCid}`,
      receiptContractUri: `ipfs://${metadataCid}`,
      paymentToken: process.env.PAYMENT_TOKEN_ADDRESS as `0x${string}`,
    });
    await buyTokens(buyerAClients, created.roundAddress, created.receiptTokenAddress, [0n], [2n], [tokenPrice]);
    console.log(`  ✓ Open prospective round ${created.roundAddress} (below threshold, not materialized).`);

    if (alignment && addresses.alignmentAttestations) {
      const projectAttester = createClients(users[0].privateKey);
      const hash = await attestAlignment(
        projectAttester as WriteClients,
        { address: addresses.alignmentAttestations, abi: AlignmentAttestationsAbi },
        toSubjectId(created.roundAddress),
        alignment.statementCid,
        PROJECT_ALIGNMENT_TOPIC,
      );
      await projectAttester.publicClient.waitForTransactionReceipt({ hash });
      console.log(`  ✓ Open prospective round vouched to local-food-systems: ${created.roundAddress}`);
    }
  }

  console.log('--- Scenario 5: Materialized Substack prospective round ---');
  {
    const channelCanonicalId = 'substack:smartwriter';
    const tokenPrice = parsePaymentTokenUnits('0.01');
    const threshold = parsePaymentTokenUnits('0.05');
    const metadataCid = await publishProspectiveRoundMetadata(
      creatorClients,
      addresses.publishedData,
      channelCanonicalId,
      'materialized',
    );
    const created = await createProspectiveRound(creatorClients as WriteClients, factory, {
      channelCanonicalId,
      tokenId: 0n,
      supply: 100n,
      price: tokenPrice,
      threshold,
      deadline,
      metadataCid,
      receiptMetadataUri: `ipfs://${metadataCid}`,
      receiptContractUri: `ipfs://${metadataCid}`,
      paymentToken: process.env.PAYMENT_TOKEN_ADDRESS as `0x${string}`,
    });
    await buyTokens(buyerAClients, created.roundAddress, created.receiptTokenAddress, [0n], [6n], [tokenPrice]);
    const materialized = await createMaterializedContentTokens(
      creatorClients as WriteClients,
      factory,
      created.roundAddress,
      `ipfs://${metadataCid}`,
      `ipfs://${metadataCid}`,
    );
    await addMaterializedContent(
      creatorClients as WriteClients,
      materialized.tokenContract,
      [MATERIALIZED_SUBSTACK_SUFFIX],
    );
    console.log(`  ✓ Materialized round ${created.roundAddress} → ${materialized.tokenContract} (+ ${MATERIALIZED_SUBSTACK_SUFFIX}).`);

    const attesterKey = (alignment?.attesterPrivateKey
      ?? process.env.CONTENT_ATTESTER_PRIVATE_KEY) as Hex | undefined;
    if (alignment && addresses.alignmentAttestations && attesterKey) {
      const attester = createClients(attesterKey);
      await fundIfNeeded(creatorClients, attester.account);
      await attestContentToPlank(
        attesterKey,
        addresses.alignmentAttestations,
        seedMaterializedContentCanonicalId(),
        alignment.statementCid,
      );
    }
  }
}
