import { parseEther } from 'viem';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateUsers, HARDHAT_PRIVATE_KEYS } from './generateUsers.js';
import { FUNDED_HARDHAT_DEV_KEYS } from './seedCauseRoster.js';
import { createSeedClients, createSeedPublicClient } from './seedRpc.js';
import { generateStatements, publishGeneratedStatement, publishGeneratedStatements } from './generateStatements.js';
import { loadAttestations, hasAttestations } from './generateAttestations.js';
import { FundingAndDelegationActions, getSeedProjectAlignmentRef, SEED_PROJECT_TEMPLATE_COUNT } from './fundingAndDelegationActions.js';
import { AttackScenarios } from './attackScenarios.js';
import { InvariantChecker } from './invariantChecker.js';
import { loadEnv, CONTRACT_ADDRESSES, RPC_URL } from './loadEnv.js';
import { attestSeedMixedContentToPlank, generateContentFundingScenarios, SEED_CONTENT_ALIGNMENT_REF } from './contentFundingActions.js';
import { publishSeedLocalFoodCause } from './seedCauseRoster.js';
import { publishSeedChristianityCause } from './seedChristianityCause.js';
import { publishSeedLeaderboardActivity } from './seedLeaderboardActivity.js';
import { BeliefsAbi, ImplicationsAbi, AlignmentAttestationsAbi, ProjectFactoryAbi, AssuranceContractAbi, DelegatableNotesAbi, NudgePublicationsAbi, PublishedDataAbi } from '@commonality/sdk/abis';
import { publishDocumentToPublishedData } from '@commonality/sdk/displayable-documents';
import { buildWorkPledgeDocument, buildWorkSkillRequestDocument } from '@commonality/sdk/volunteer-discovery';
import { toSubjectId, PROJECT_ALIGNMENT_TOPIC } from '@commonality/sdk/fundingportals';
import { cidToBytes32, type IpfsCidV1, type IPFSConfig, uploadToIPFS } from '@commonality/sdk/utils';
import type { User, Statement, SimulationContracts } from './types.js';
import { pickFakeSkills } from './skillCatalog.js';
import type { Attestation } from './generateAttestations.js';
import { createIPFSConfigInNodeJSFromTheUsualEnvVars } from '@commonality/sdk/node';
import {
  buildSeedStatementRefMap,
  getSeedStatementRefKey,
  loadOriginalSeedStatementRecords,
  loadSeedWorkerOutputs,
  verifySeedWorkerOutputs,
  type SeedStatementRef,
} from './seedWorkerOutputs.js';
import { parsePaymentTokenUnits } from './paymentTokenUnits.js';
import { writeTestDataRun } from './testDataArtifacts.js';

const paymentTokenFundingAbi = [
  {
    name: 'transfer',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    name: 'mintTo',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
] as const;

const BELIEVES = 1;
const DISBELIEVES = 2;


function createTestClients(privateKey: `0x${string}`, rpcUrl = 'http://localhost:8545') {
  return createSeedClients(privateKey, rpcUrl);
}

type TestClients = ReturnType<typeof createTestClients>;

async function believeStatement(
  clients: TestClients,
  contract: { address: `0x${string}` | undefined; abi: readonly unknown[] },
  statementCid: IpfsCidV1
): Promise<`0x${string}`> {
  const hash = await clients.walletClient.writeContract({
    address: contract.address as `0x${string}`,
    abi: contract.abi,
    functionName: 'setBelief',
    args: [cidToBytes32(statementCid), BELIEVES],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account,
  });
  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function disbelieveStatement(
  clients: TestClients,
  contract: { address: `0x${string}` | undefined; abi: readonly unknown[] },
  statementCid: IpfsCidV1
): Promise<`0x${string}`> {
  const hash = await clients.walletClient.writeContract({
    address: contract.address as `0x${string}`,
    abi: contract.abi,
    functionName: 'setBelief',
    args: [cidToBytes32(statementCid), DISBELIEVES],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account,
  });
  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function attestImplication(
  clients: TestClients,
  contract: { address: `0x${string}` | undefined; abi: readonly unknown[] },
  fromStatementCid: IpfsCidV1,
  toStatementCid: IpfsCidV1,
  explanationCid: `0x${string}`
): Promise<`0x${string}`> {
  const fromBytes32 = cidToBytes32(fromStatementCid);
  const toBytes32 = cidToBytes32(toStatementCid);

  const hash = await clients.walletClient.writeContract({
    address: contract.address as `0x${string}`,
    abi: contract.abi,
    functionName: 'attestImplication',
    args: [fromBytes32, toBytes32, explanationCid],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account,
  });
  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function attestAlignment(
  clients: TestClients,
  contract: { address: `0x${string}` | undefined; abi: readonly unknown[] },
  subjectAddress: `0x${string}`,
  statementCid: IpfsCidV1,
  topicStatementCid: IpfsCidV1
): Promise<`0x${string}`> {

  const hash = await clients.walletClient.writeContract({
    address: contract.address as `0x${string}`,
    abi: contract.abi,
    functionName: 'attestAlignment',
    args: [toSubjectId(subjectAddress), cidToBytes32(statementCid), cidToBytes32(topicStatementCid)],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account,
  });
  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function attestSuccess(
  clients: TestClients,
  contract: { address: `0x${string}` | undefined; abi: readonly unknown[] },
  subjectAddress: `0x${string}`,
  statementCid: IpfsCidV1,
  topicStatementCid: IpfsCidV1
): Promise<`0x${string}`> {

  const hash = await clients.walletClient.writeContract({
    address: contract.address as `0x${string}`,
    abi: contract.abi,
    functionName: 'attestSuccess',
    args: [toSubjectId(subjectAddress), cidToBytes32(statementCid), cidToBytes32(topicStatementCid)],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account,
  });
  await clients.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

loadEnv();
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Main simulation runner
 * Deploys contracts, generates data, executes random user actions
 */

interface SimulationRunnerOptions {
  numUsers?: number;
  numRounds?: number;
  statementLimit?: number;
  maxActionsPerUserPerRound?: number;
  universePath?: string;
  testnetRun?: boolean;
}

class SimulationRunner {
  clients: Record<string, TestClients>;
  contracts: SimulationContracts;
  users: User[];
  statements: Statement[];
  attestations: Attestation[];
  actions: Array<Record<string, unknown>>;
  metrics: {
    gasUsed: Record<string, number[]>;
    actionCounts: Record<string, number>;
    errors: Array<Record<string, unknown>>;
  };
  fundingDelegation: FundingAndDelegationActions | null;
  attackScenarios: AttackScenarios | null;
  invariantChecker: InvariantChecker | null;
  usePreGeneratedAttestations: boolean;
  useHardhatAccounts: boolean;
  options: SimulationRunnerOptions;

  constructor(options: SimulationRunnerOptions = {}) {
    this.clients = {};
    this.contracts = {};
    this.users = [];
    this.statements = [];
    this.attestations = [];
    this.actions = [];
    this.metrics = {
      gasUsed: {},
      actionCounts: {},
      errors: []
    };
    this.fundingDelegation = null;
    this.attackScenarios = null;
    this.invariantChecker = null;
    this.usePreGeneratedAttestations = true;
    this.useHardhatAccounts = false;
    this.options = options;
  }

  async initialize(numUsers = 50): Promise<void> {
    console.log('=== Initializing Simulation ===\n');

    const ipfsConfig = createIPFSConfigInNodeJSFromTheUsualEnvVars();
    
    console.log('Loading contract addresses from .env...');
    this.loadContracts();

    // Generate or load users
    console.log('\nGenerating users...');
    try {
      if (this.options.testnetRun) throw new Error('Testnet runs always use fresh disposable users');
      const usersPath = join(__dirname, 'data', 'users.json');
      const data = await fs.readFile(usersPath, 'utf-8');
      this.users = (JSON.parse(data) as User[]).map((user) => ({
        ...user,
        skills: user.skills?.length ? user.skills : pickFakeSkills(user.address, 'user'),
      }));
      console.log(`Loaded ${this.users.length} existing users`);
      if (this.users.length > numUsers) {
        this.users = this.users.slice(0, numUsers);
        console.log(`Using first ${this.users.length} users for this run`);
      }
    } catch {
      this.users = await generateUsers(numUsers, { useHardhatAccounts: this.useHardhatAccounts });
    }

    if (this.options.maxActionsPerUserPerRound !== undefined) {
      this.users = this.users.map(user => ({
        ...user,
        actionsPerRound: Math.min(user.actionsPerRound, this.options.maxActionsPerUserPerRound!),
      }));
      console.log(`Capped user actions at ${this.options.maxActionsPerUserPerRound} per round`);
    }

    // Generate or load statements
    console.log('\nGenerating statements...');
    try {
      if (this.options.testnetRun) throw new Error('Testnet runs generate a fresh bounded statement set');
      if (this.options.universePath) {
        throw new Error('Regenerating statements from explicit universe path');
      }
      const stmtsPath = join(__dirname, 'data', 'statements.json');
      const data = await fs.readFile(stmtsPath, 'utf-8');
      this.statements = JSON.parse(data) as Statement[];
      console.log(`Loaded ${this.statements.length} existing statements`);
      if (this.options.statementLimit !== undefined && this.statements.length > this.options.statementLimit) {
        this.statements = this.statements.slice(0, this.options.statementLimit);
        console.log(`Using first ${this.statements.length} statements for this run`);
      }
    } catch {
      this.statements = await generateStatements(ipfsConfig, {
        limit: this.options.statementLimit,
        universePath: this.options.universePath,
        deferPublication: this.options.testnetRun,
      });
    }

    if (this.options.testnetRun) {
      console.log('\nFunding disposable testnet user accounts...');
      await this.fundUsers();
    }

    // Publish generated statements. Testnet users need gas before this step.
    console.log(`\nPublishing statements to ${CONTRACT_ADDRESSES.publishedData ? 'PublishedData' : 'IPFS'}...`);
    await this.publishGeneratedStatements(ipfsConfig);

    // Load pre-generated attestations
    console.log('\nLoading pre-generated attestations...');
    const attestationsExist = await hasAttestations();
    if (attestationsExist && this.usePreGeneratedAttestations) {
      this.attestations = await loadAttestations();
      console.log(`Loaded ${this.attestations.length} pre-generated attestations`);
    } else {
      console.log('Using random attestation decisions (no LLM)');
    }

    // Fund users with ETH
    if (!this.options.testnetRun) {
      console.log('\nFunding user accounts...');
      await this.fundUsers();
    }

    // Initialize funding and delegation actions
    console.log('\nInitializing funding and delegation actions...');
    this.fundingDelegation = new FundingAndDelegationActions(
      this.contracts,
      this.users,
      this.statements
    );

    // Initialize attack scenarios
    console.log('\nInitializing attack scenarios module...');
    this.attackScenarios = new AttackScenarios(
      this.contracts,
      this.users,
      this.statements
    );

    // Initialize invariant checker
    console.log('\nInitializing invariant checker...');
    this.invariantChecker = new InvariantChecker(
      this.contracts,
      this.users,
      this.statements
    );

    console.log('\n=== Initialization Complete ===\n');
  }

  loadContracts(): void {
    this.contracts = {
      beliefs: {
        address: CONTRACT_ADDRESSES.beliefs as `0x${string}` | undefined,
        abi: BeliefsAbi
      },
      implications: {
        address: CONTRACT_ADDRESSES.implications as `0x${string}` | undefined,
        abi: ImplicationsAbi
      },
      alignmentAttestations: {
        address: CONTRACT_ADDRESSES.alignmentAttestations as `0x${string}` | undefined,
        abi: AlignmentAttestationsAbi
      },
      delegatableNotes: {
        address: CONTRACT_ADDRESSES.delegatableNotes as `0x${string}` | undefined,
        abi: DelegatableNotesAbi
      },
      projectFactory: {
        address: CONTRACT_ADDRESSES.projectFactory as `0x${string}` | undefined,
        abi: ProjectFactoryAbi
      },
      assuranceContract: {
        address: undefined,
        abi: AssuranceContractAbi
      }
    };

    console.log(`  Beliefs: ${this.contracts.beliefs?.address}`);
    console.log(`  Implications: ${this.contracts.implications?.address}`);
    console.log(`  AlignmentAttestations: ${this.contracts.alignmentAttestations?.address}`);
    console.log(`  DelegatableNotes: ${this.contracts.delegatableNotes?.address}`);
    console.log(`  ProjectFactory: ${this.contracts.projectFactory?.address}`);
  }

  getClientsForUser(user: User): TestClients {
    return createTestClients(user.privateKey, RPC_URL);
  }

  async publishGeneratedStatements(ipfsConfig: IPFSConfig): Promise<void> {
    const publishedDataAddress = CONTRACT_ADDRESSES.publishedData as `0x${string}` | undefined;
    const publisherKeys = (this.options.testnetRun
      ? this.users.map((user) => user.privateKey)
      : FUNDED_HARDHAT_DEV_KEYS.length > 0
      ? FUNDED_HARDHAT_DEV_KEYS
      : HARDHAT_PRIVATE_KEYS
    ).slice(0, 8) as `0x${string}`[];
    const publishers = publisherKeys.map((key) => createSeedClients(key, RPC_URL));
    const { uploaded, failed } = await publishGeneratedStatements(
      this.statements,
      ipfsConfig,
      publishers,
      publishedDataAddress,
    );

    console.log(`  Published ${uploaded} statements to ${publishedDataAddress ? 'PublishedData' : 'IPFS'} (${failed} failed)`);
  }

  async fundUsers(): Promise<void> {
    const publicClient = createSeedPublicClient(RPC_URL);

    const funderKey = this.options.testnetRun
      ? process.env.TEST_DATA_FUNDER_PRIVATE_KEY as `0x${string}` | undefined
      : HARDHAT_PRIVATE_KEYS[0];
    if (!funderKey) throw new Error('TEST_DATA_FUNDER_PRIVATE_KEY is required for a Base Sepolia test-data run.');
    const funderClient = createTestClients(funderKey, RPC_URL);

    const paymentTokenAddress = process.env.PAYMENT_TOKEN_ADDRESS as `0x${string}` | undefined;
    const paymentTokenAmount = parsePaymentTokenUnits('1000');
    let fundedCount = 0;
    let paymentTokenFundedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < this.users.length; i++) {
      const user = this.users[i];

      const totalAmount = this.options.testnetRun
        ? parseEther(process.env.TEST_DATA_USER_ETH ?? '0.0005')
        : parseEther('1') + parseEther(user.wealth.toString()) + parseEther('0.5');

      try {
        const hash = await funderClient.walletClient.sendTransaction({
          to: user.address,
          value: totalAmount
        });
        await publicClient.waitForTransactionReceipt({ hash });

        if (paymentTokenAddress) {
          try {
            const paymentTokenHash = await funderClient.walletClient.writeContract({
              address: paymentTokenAddress,
              abi: paymentTokenFundingAbi,
              functionName: 'transfer',
              args: [user.address, paymentTokenAmount],
              chain: funderClient.walletClient.chain,
              account: funderClient.walletClient.account!,
            });
            await publicClient.waitForTransactionReceipt({ hash: paymentTokenHash });
            paymentTokenFundedCount++;
          } catch {
            // Local/test deployments use FreeERC20, where anyone can mint tokens.
            // Fall back to minting when the deployer's pre-minted balance is not
            // large enough for the fake-data simulation's 18-decimal-sized budget.
            const paymentTokenHash = await funderClient.walletClient.writeContract({
              address: paymentTokenAddress,
              abi: paymentTokenFundingAbi,
              functionName: 'mintTo',
              args: [user.address, paymentTokenAmount],
              chain: funderClient.walletClient.chain,
              account: funderClient.walletClient.account!,
            });
            await publicClient.waitForTransactionReceipt({ hash: paymentTokenHash });
            paymentTokenFundedCount++;
          }
        }

        fundedCount++;
      } catch (err) {
        const error = err as Error;
        failedCount++;
        if (failedCount <= 3) {
          console.log(`  Failed to fund user ${user.id}: ${error.message}`);
        }
      }
    }

    const paymentTokenSummary = paymentTokenAddress
      ? ` and ${paymentTokenFundedCount} users with payment tokens`
      : ' (PAYMENT_TOKEN_ADDRESS not set; skipped payment-token funding)';
    console.log(`  Funded ${fundedCount} users with ETH${paymentTokenSummary} (${failedCount} failed)`);
  }

  getRandomUser(): User {
    return this.users[Math.floor(Math.random() * this.users.length)];
  }

  getRandomStatement(): Statement {
    return this.statements[Math.floor(Math.random() * this.statements.length)];
  }

  getPreGeneratedAttestation(fromStatementCid: IpfsCidV1, toStatementCid: IpfsCidV1): Attestation | undefined {
    if (!this.usePreGeneratedAttestations || this.attestations.length === 0) {
      return undefined;
    }
    return this.attestations.find(a =>
      a.fromStatementCid === fromStatementCid && a.toStatementCid === toStatementCid
    );
  }

  getRelevantStatements(user: User): Statement[] {
    // Get statements matching user's interests
    const relevant = this.statements.filter(stmt => {
      const interests = user.interests as Record<string, unknown>;
      if (!interests[stmt.domain]) return false;

      const userPosition = interests[stmt.domain];
      const stmtPosition = stmt.position;

      // For categorical domains, exact match
      if (typeof userPosition === 'string') {
        return stmtPosition === userPosition || stmtPosition === 'coalition' || stmtPosition === 'commonality';
      }

      // For spectrum domains, check if any axis matches
      if (typeof userPosition === 'object' && userPosition !== null) {
        for (const [axis, value] of Object.entries(userPosition as Record<string, string>)) {
          if (stmtPosition.includes(`${axis}-${value}`)) {
            return true;
          }
        }
      }

      return false;
    });

    return relevant.length > 0 ? relevant : this.statements;
  }

  async performAction(actionType: string, user: User): Promise<void> {
    const needsStatements = actionType === 'setBelief'
      || actionType === 'setBeliefsInBatch'
      || actionType === 'attestImplication';
    if (needsStatements && this.statements.length === 0) {
      return;
    }

    const clients = this.getClientsForUser(user);
    const publicClient = clients.publicClient;

    try {
      let hash: `0x${string}` | undefined;
      let receipt: Awaited<ReturnType<typeof publicClient.getTransactionReceipt>> | undefined;

      switch (actionType) {
        case 'setBelief': {
          const statements = this.getRelevantStatements(user);
          const stmt = statements[Math.floor(Math.random() * statements.length)];
          const beliefState = Math.random() > 0.1 ? 1 : 2; // 90% believe, 10% disbelieve

          if (!stmt.cid) {
            console.warn(`  Statement has no CID, skipping`);
            break;
          }

          if (beliefState === 1) {
            hash = await believeStatement(clients, this.contracts.beliefs!, stmt.cid);
          } else {
            hash = await disbelieveStatement(clients, this.contracts.beliefs!, stmt.cid);
          }
          receipt = await publicClient.getTransactionReceipt({ hash });

          this.recordAction('setBelief', user, { statementId: stmt.cid, beliefState }, receipt);
          break;
        }

        case 'setBeliefsInBatch': {
          const statements = this.getRelevantStatements(user);
          const numStatements = Math.min(3, statements.length);
          const selected: IpfsCidV1[] = [];
          const beliefs: number[] = [];

          for (let i = 0; i < numStatements; i++) {
            const stmt = statements[Math.floor(Math.random() * statements.length)];
            if (!stmt.cid) {
              console.warn(`  Statement has no CID, skipping`);
              continue;
            }
            selected.push(stmt.cid);
            beliefs.push(Math.random() > 0.1 ? 1 : 2);
          }

          if (selected.length === 0) {
            console.warn(`  No statements with CIDs available, skipping batch`);
            break;
          }

          hash = await clients.walletClient.writeContract({
            address: this.contracts.beliefs!.address as `0x${string}`,
            abi: this.contracts.beliefs!.abi,
            functionName: 'setBeliefsInBatch',
            args: [selected.map(cidToBytes32), beliefs],
            chain: clients.walletClient.chain,
            account: clients.walletClient.account,
          });
          await clients.publicClient.waitForTransactionReceipt({ hash });
          if (hash) {
            receipt = await publicClient.getTransactionReceipt({ hash });
            this.recordAction('setBeliefsInBatch', user, { count: selected.length }, receipt);
          }
          break;
        }

        case 'attestImplication': {
          // Try to use pre-generated attestation, otherwise use random
          const stmt1 = this.getRandomStatement();
          const stmt2 = this.getRandomStatement();

          if (stmt1 !== stmt2 && stmt1.domain === stmt2.domain) {
            let implies = false;

            // Check pre-generated attestations first
            const preGen = this.getPreGeneratedAttestation(stmt1.cid!, stmt2.cid!);
            if (preGen) {
              implies = true;
              console.log(`  Using pre-generated attestation: ${preGen.id} (confidence: ${preGen.confidence})`);
            } else if (this.attestations.length > 0) {
              // Find any attestation where S1 appears as source
              const outbound = this.attestations.filter(a => a.fromStatementCid === stmt1.cid!);
              if (outbound.length > 0) {
                const randomAtt = outbound[Math.floor(Math.random() * outbound.length)];
                if (randomAtt.toStatementCid === stmt2.cid!) {
                  implies = true;
                }
              }
            } else {
              // Fallback to random for testing without LLM
              implies = Math.random() > 0.7; // 30% chance of implication
            }

            if (implies) {
              hash = await attestImplication(
                clients,
                this.contracts.implications!,
                stmt1.cid!,
                stmt2.cid!,
                '0x0000000000000000000000000000000000000000000000000000000000000000'
              );
              receipt = await publicClient.getTransactionReceipt({ hash });

              this.recordAction('attestImplication', user, { from: stmt1.cid, to: stmt2.cid }, receipt);
            }
          }
          break;
        }

        case 'attestProjectAlignment': {
          const createdProjects = this.fundingDelegation?.createdProjects ?? [];
          if (createdProjects.length === 0) {
            break;
          }

          const project = createdProjects[Math.floor(Math.random() * createdProjects.length)];
          const alignmentRef = getSeedProjectAlignmentRef(project.seedProjectIndex);
          const candidateStatements = this.statements.filter(stmt =>
            stmt.domain === alignmentRef.collectionId && stmt.position === alignmentRef.groupId && stmt.cid
          );
          const stmt = candidateStatements[Math.floor(Math.random() * candidateStatements.length)]
            ?? this.getRandomStatement();

          if (!stmt.cid) {
            console.warn(`  Statement has no CID, skipping project alignment`);
            break;
          }

          hash = await attestAlignment(
            clients,
            this.contracts.alignmentAttestations!,
            project.assuranceContract,
            stmt.cid,
            PROJECT_ALIGNMENT_TOPIC
          );
          receipt = await publicClient.getTransactionReceipt({ hash });

          this.recordAction('attestProjectAlignment', user, {
            project: project.assuranceContract,
            projectKind: project.seedProjectKind,
            statement: stmt.cid,
          }, receipt);
          break;
        }

        // Funding actions
        case 'createProject': {
          const result = await this.fundingDelegation!.createProject(user);
          if (result.success) {
            this.recordAction('createProject', user, { project: result.project }, result.receipt);
          } else {
            this.metrics.errors.push({ action: actionType, user: user.id, error: result.error });
          }
          break;
        }

        case 'purchaseFromPrimaryMarket': {
          const balance = await publicClient.getBalance({ address: user.address });
          const estimatedCost = parseEther('2');

          if (this.fundingDelegation!.createdProjects.length > 0 && balance > estimatedCost) {
            try {
              const project = this.fundingDelegation!.createdProjects[
                Math.floor(Math.random() * this.fundingDelegation!.createdProjects.length)
              ];
              if (!project || !project.tokenIds || !project.tokenIds.length) break;
              const tokenId = project.tokenIds[Math.floor(Math.random() * project.tokenIds.length)];
              const count = Math.floor(Math.random() * 2) + 1; // 1-2 tokens only

              const result = await this.fundingDelegation!.purchaseFromPrimaryMarket(user, project, tokenId, count);
              if (result.success) {
                this.recordAction('purchaseFromPrimaryMarket', user, { project: project.erc1155, tokenId, count }, result.receipt);
              } else {
                this.metrics.errors.push({ action: actionType, user: user.id, error: result.error });
              }
            } catch (err) {
              const error = err as Error;
              this.metrics.errors.push({ action: actionType, user: user.id, error: error.message });
            }
          }
          break;
        }

        case 'depositToNote': {
          const balance = await publicClient.getBalance({ address: user.address });
          const amount = parseEther((Math.random() * 0.3 + 0.05).toFixed(2)); // 0.05-0.35 ETH
          const needed = amount + parseEther('1'); // amount + larger gas buffer

          if (balance > needed) {
            try {
              const result = await this.fundingDelegation!.depositToNote(user, amount);
              if (result.success) {
                this.recordAction('depositToNote', user, { noteId: result.note?.noteId, amount: amount.toString() }, result.receipt);
              } else {
                this.metrics.errors.push({ action: actionType, user: user.id, error: result.error });
              }
            } catch (err) {
              const error = err as Error;
              this.metrics.errors.push({ action: actionType, user: user.id, error: error.message });
            }
          }
          break;
        }

        case 'delegateNote': {
          const userNotes = this.fundingDelegation!.getDelegatableNotesExcluding(user, [user.address]);
          if (userNotes.length > 0) {
            const note = userNotes[Math.floor(Math.random() * userNotes.length)];
            const delegateTo = this.getRandomUser().address;
            const amountToDelegate = BigInt(note.amount) / BigInt(2); // Delegate half

            const result = await this.fundingDelegation!.delegateNote(user, note.noteId, delegateTo, amountToDelegate);
            if (result.success) {
              this.recordAction('delegateNote', user, {
                noteId: note.noteId,
                delegateTo,
                amount: amountToDelegate.toString()
              }, result.receipt);
            } else {
              this.metrics.errors.push({ action: actionType, user: user.id, error: result.error, noteId: note.noteId });
            }
          }
          break;
        }

        case 'pledgeWorkSkill':
        case 'requestWorkSkill': {
          const publishedData = CONTRACT_ADDRESSES.publishedData as `0x${string}` | undefined;
          const withCid = this.statements.filter((stmt) => stmt.cid);
          if (!publishedData || withCid.length === 0 || user.skills.length === 0) break;
          const stmt = withCid[Math.floor(Math.random() * withCid.length)]!;
          const needed = this.fundingDelegation?.createdProjects.find((project) => project.requiredSkills.length > 0);
          const requesting = actionType === 'requestWorkSkill';
          const skills = requesting && needed ? needed.requiredSkills : user.skills;
          const input = {
            statementCid: stmt.cid!,
            skills,
            note: requesting
              ? `This work needs someone who can do ${skills.join(' and ')}.`
              : `I can help with ${user.skills.join(' and ')} toward this statement.`,
          };
          const document = requesting ? buildWorkSkillRequestDocument(input) : buildWorkPledgeDocument(input);
          const published = await publishDocumentToPublishedData(
            clients,
            { address: publishedData, abi: PublishedDataAbi },
            document,
          );
          hash = published.txHash;
          receipt = await publicClient.getTransactionReceipt({ hash });
          this.recordAction(actionType, user, { statementId: stmt.cid, skills }, receipt);
          break;
        }

        case 'revokeDelegation': {
          const userNotes = this.fundingDelegation!.getRevocableNotes(user);
          if (userNotes.length > 0) {
            const note = userNotes[Math.floor(Math.random() * userNotes.length)];
            const result = await this.fundingDelegation!.revokeDelegation(user, note.noteId);
            if (result.success) {
              this.recordAction('revokeDelegation', user, { noteId: note.noteId }, result.receipt);
            } else {
              this.metrics.errors.push({ action: actionType, user: user.id, error: result.error, noteId: note.noteId });
            }
          }
          break;
        }

        default:
          console.log(`Unknown action type: ${actionType}`);
      }
    } catch (error) {
      const err = error as Error;
      this.metrics.errors.push({
        action: actionType,
        user: user.id,
        error: err.message
      });
      console.log(`  Error in ${actionType} for user ${user.id}: ${err.message}`);
    }
  }

  recordAction(
    actionType: string,
    user: User,
    data: Record<string, unknown>,
    receipt: { gasUsed: bigint; blockNumber: bigint } | undefined
  ): void {
    this.actions.push({
      timestamp: Date.now(),
      actionType,
      userId: user.id,
      data,
      gasUsed: receipt?.gasUsed?.toString(),
      blockNumber: receipt?.blockNumber
    });

    if (receipt) {
      // Update metrics
      if (!this.metrics.gasUsed[actionType]) {
        this.metrics.gasUsed[actionType] = [];
      }
      this.metrics.gasUsed[actionType].push(Number(receipt.gasUsed));

      if (!this.metrics.actionCounts[actionType]) {
        this.metrics.actionCounts[actionType] = 0;
      }
      this.metrics.actionCounts[actionType]++;
    }
  }

  async runSimulation(rounds = 5): Promise<void> {
    console.log('=== Running Simulation ===\n');

    const actionTypes = [
      { type: 'setBelief', weight: 0.35 },
      { type: 'setBeliefsInBatch', weight: 0.15 },
      { type: 'attestImplication', weight: 0.10 },
      { type: 'attestProjectAlignment', weight: 0.10 },
      { type: 'createProject', weight: 0.05 },
      { type: 'purchaseFromPrimaryMarket', weight: 0.08 },
      { type: 'depositToNote', weight: 0.06 },
      { type: 'delegateNote', weight: 0.04 },
      { type: 'revokeDelegation', weight: 0.02 },
      { type: 'pledgeWorkSkill', weight: 0.03 },
      { type: 'requestWorkSkill', weight: 0.02 },
    ];

    for (let round = 0; round < rounds; round++) {
      console.log(`\n--- Round ${round + 1}/${rounds} ---`);

      // Each user performs actions based on their engagement level
      for (const user of this.users) {
        const numActions = user.actionsPerRound;

        for (let i = 0; i < numActions; i++) {
          // Select action type based on weights
          const rand = Math.random();
          let cumulative = 0;
          let selectedAction = actionTypes[0].type;

          for (const { type, weight } of actionTypes) {
            cumulative += weight;
            if (rand < cumulative) {
              selectedAction = type;
              break;
            }
          }

          await this.performAction(selectedAction, user);
        }
      }

      console.log(`  Completed ${this.actions.length} total actions`);
    }

    console.log('\n=== Simulation Complete ===\n');
  }

  async saveResults(): Promise<void> {
    const bigIntReplacer = (_key: string, value: unknown) => {
      if (typeof value === 'bigint') {
        return value.toString();
      }
      return value;
    };

    // Ensure output directory exists
    await fs.mkdir(join(__dirname, 'output'), { recursive: true });

    // Save actions log
    const actionsPath = join(__dirname, 'output', 'actions.json');
    await fs.writeFile(actionsPath, JSON.stringify(this.actions, bigIntReplacer, 2));

    // Calculate and save metrics
    const metricsReport = {
      totalActions: this.actions.length,
      actionCounts: this.metrics.actionCounts,
      errors: this.metrics.errors
    };

    const metricsPath = join(__dirname, 'output', 'metrics.json');
    await fs.writeFile(metricsPath, JSON.stringify(metricsReport, bigIntReplacer, 2));

    const chainId = Number(process.env.CHAIN_ID ?? process.env.VITE_CHAIN_ID ?? '31337');
    const network = chainId === 31337 ? 'local' : chainId === 84532 ? 'testnet' : undefined;
    if (!network) {
      throw new Error(`Test-data artifacts are disabled for unsupported chain ${chainId}. Mainnet is never allowed.`);
    }
    await writeTestDataRun({
      network,
      chainId,
      gitCommit: process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT,
      parameters: { ...this.options },
      entities: {
        statements: this.statements,
        projects: this.fundingDelegation?.createdProjects ?? [],
        contracts: Object.fromEntries(Object.entries(this.contracts).map(([name, contract]) => [name, contract?.address])),
      },
      users: this.users.map((user) => ({ ...user, label: `Fake user ${user.id + 1}` })),
      actions: this.actions,
      metrics: metricsReport,
    });

    console.log('Results Summary:');
    console.log(`  Total actions: ${metricsReport.totalActions}`);
    console.log(`  Action breakdown:`);
    for (const [type, count] of Object.entries(metricsReport.actionCounts)) {
      console.log(`    ${type}: ${count}`);
    }
    if (metricsReport.errors.length > 0) {
      console.log(`\n  Errors: ${metricsReport.errors.length}`);
      const errorsByType: Record<string, number> = {};
      for (const err of metricsReport.errors) {
        const action = err.action as string;
        errorsByType[action] = (errorsByType[action] || 0) + 1;
      }
      console.log(`  Errors by type:`, errorsByType);
      console.log(`  Error details:`);
      for (const err of metricsReport.errors.slice(0, 15)) {
        console.log(`    - ${err.action} (user ${err.user}): ${err.error}`);
        if (err.noteId) {
          console.log(`      noteId: ${err.noteId}`);
        }
      }
      if (metricsReport.errors.length > 15) {
        console.log(`    ... and ${metricsReport.errors.length - 15} more`);
      }
    }

    // Show hardhat account[0] actions if using hardhat accounts
    if (this.useHardhatAccounts && this.users.length > 0) {
      const hardhatAccount0Address = this.users[0].address;
      const hardhat0Actions = this.actions.filter(a => a.userId === this.users[0].id);
      console.log(`\n  Hardhat account[0] (${hardhatAccount0Address.slice(0, 10)}...) actions: ${hardhat0Actions.length}`);
      if (hardhat0Actions.length > 0) {
        const actionsByType: Record<string, number> = {};
        for (const action of hardhat0Actions) {
          const type = action.actionType as string;
          actionsByType[type] = (actionsByType[type] || 0) + 1;
        }
        console.log(`    Breakdown:`, actionsByType);
      }
    }
  }

  async runAttackScenarios(): Promise<{
    attackResults: ReturnType<AttackScenarios['getResults']>;
    detectionResults: Awaited<ReturnType<AttackScenarios['detectAttacks']>>;
  } | undefined> {
    console.log('\n=== Running Attack Scenarios ===\n');

    if (!this.attackScenarios) {
      console.log('Attack scenarios not initialized');
      return;
    }

    // Take snapshot before attacks
    await this.invariantChecker!.takeSnapshot('before_attacks');

    // Run Sybil attack
    console.log('\n--- Sybil Attack ---');
    await this.attackScenarios.sybilAttack(this.users[0], 30);

    // Run spam attack
    console.log('\n--- Spam Attack ---');
    await this.attackScenarios.spamAttack(30);

    // Run malicious attester attack
    console.log('\n--- Malicious Attester Attack ---');
    await this.attackScenarios.maliciousAttesterAttack(20);

    // Run commission exploitation attack
    console.log('\n--- Commission Exploitation Attack ---');
    await this.attackScenarios.commissionExploitationAttack();

    // Detect attacks
    const detectionResults = await this.attackScenarios.detectAttacks();

    // Take snapshot after attacks
    await this.invariantChecker!.takeSnapshot('after_attacks');

    return {
      attackResults: this.attackScenarios.getResults(),
      detectionResults
    };
  }

  async runInvariantChecks(): Promise<Awaited<ReturnType<InvariantChecker['runAllChecks']>> | undefined> {
    console.log('\n=== Running Invariant Checks ===\n');

    if (!this.invariantChecker) {
      console.log('Invariant checker not initialized');
      return;
    }

    // Take initial snapshot
    await this.invariantChecker.takeSnapshot('initial');

    // Run all invariant checks
    const results = await this.invariantChecker.runAllChecks();

    return results;
  }
}

interface SeedStatementOnChain extends SeedStatementRef {
  cid: IpfsCidV1;
}

async function mapSeedStatementsToUploadedCids(statements: Statement[]): Promise<Map<string, SeedStatementOnChain>> {
  const seedRecords = await loadOriginalSeedStatementRecords();
  const seedRefsByContent = new Map(seedRecords.map((record) => [
    `${record.collection.id}\u0000${record.group.id}\u0000${record.statement.text}`,
    {
      collectionId: record.collection.id,
      groupId: record.group.id,
      statementId: record.statement.id,
    },
  ]));

  const mapped: SeedStatementOnChain[] = [];
  for (const statement of statements) {
    if (!statement.cid) continue;
    const ref = seedRefsByContent.get(`${statement.domain}\u0000${statement.position}\u0000${statement.content.text}`);
    if (!ref) continue;
    mapped.push({ ...ref, cid: statement.cid });
  }

  return buildSeedStatementRefMap(mapped);
}

function requireSeedStatement(
  statementsByRef: Map<string, SeedStatementOnChain>,
  ref: SeedStatementRef,
  purpose: string,
): SeedStatementOnChain {
  const statement = statementsByRef.get(getSeedStatementRefKey(ref));
  if (!statement) {
    throw new Error(`Seed worker output references missing statement for ${purpose}: ${getSeedStatementRefKey(ref)}`);
  }
  return statement;
}

/**
 * Tiny/small/medium seeds load generated statements, not the curated seed
 * universe, so local-food-systems is usually missing. Nightly wipe+reseed
 * uses `--seed=tiny`; without this plank the Commonality cause has no
 * aligned projects.
 */
async function ensureMappedSeedStatement(
  simulation: SimulationRunner,
  ref: SeedStatementRef,
): Promise<IpfsCidV1 | undefined> {
  const alreadyMapped = await mapSeedStatementsToUploadedCids(simulation.statements);
  const existing = alreadyMapped.get(getSeedStatementRefKey(ref));
  if (existing) return existing.cid;

  const records = await loadOriginalSeedStatementRecords();
  const record = records.find((candidate) =>
    candidate.collection.id === ref.collectionId
    && candidate.group.id === ref.groupId
    && candidate.statement.id === ref.statementId
  );
  if (!record) {
    console.warn(`Could not find curated seed statement ${getSeedStatementRefKey(ref)}.`);
    return undefined;
  }

  const statement: Statement = {
    domain: record.collection.id,
    position: record.group.id,
    statementType: 'simple',
    content: {
      text: record.statement.text,
      domain: record.collection.id,
      position: record.group.id,
    },
  };

  const ipfsConfig = createIPFSConfigInNodeJSFromTheUsualEnvVars();
  const publisher = simulation.users[0] ? simulation.getClientsForUser(simulation.users[0]) : undefined;
  const publishedDataAddress = CONTRACT_ADDRESSES.publishedData as `0x${string}` | undefined;
  try {
    statement.cid = await publishGeneratedStatement(
      ipfsConfig,
      statement.content,
      statement.domain,
      statement.position,
      statement.statementType,
      { clients: publisher, publishedDataAddress },
    );
  } catch (error) {
    console.warn(`Failed to publish curated seed statement ${getSeedStatementRefKey(ref)}.`, error);
    return undefined;
  }

  simulation.statements.push(statement);
  console.log(`  Published curated seed statement ${ref.statementId} → ${statement.cid}`);
  return statement.cid;
}

async function publishSeedWorkerOutputs(simulation: SimulationRunner): Promise<void> {
  const nudgePublicationsAddress = process.env.NUDGE_PUBLICATIONS_CONTRACT_ADDRESS as `0x${string}` | undefined;
  if (!nudgePublicationsAddress) {
    console.warn('NUDGE_PUBLICATIONS_CONTRACT_ADDRESS not configured — skipping seed worker-output publications.');
    return;
  }

  console.log('\n=== Publishing pre-generated seed worker outputs ===\n');

  await verifySeedWorkerOutputs();
  const seedWorkerOutputs = await loadSeedWorkerOutputs();
  const statementsByRef = await mapSeedStatementsToUploadedCids(simulation.statements);
  if (statementsByRef.size === 0) {
    console.warn('No formal seed statements with CIDs available — skipping seed worker-output publications.');
    return;
  }

  const nudgerPrivateKey = HARDHAT_PRIVATE_KEYS[0];
  const clients = createTestClients(nudgerPrivateKey, RPC_URL);
  const nudger = clients.account;
  const ipfsConfig = createIPFSConfigInNodeJSFromTheUsualEnvVars();
  const publishedAt = Math.floor(Date.now() / 1000);

  const curatedEntries = seedWorkerOutputs.explorerCollection.entries.map((entry) => {
    const onChainStatement = requireSeedStatement(statementsByRef, entry, 'explorer collection');
    return {
      cid: onChainStatement.cid,
      label: entry.label,
      topicArea: entry.topicArea,
    };
  });

  if (!simulation.contracts.beliefs) {
    throw new Error('Beliefs contract is required to publish seed worker outputs');
  }
  for (const entry of curatedEntries) {
    await believeStatement(clients, simulation.contracts.beliefs, entry.cid);
  }
  console.log(`Seed nudger signed ${curatedEntries.length} curated Explorer statements.`);

  if (simulation.contracts.implications) {
    for (const pair of seedWorkerOutputs.implicationFinder.pairs) {
      const from = requireSeedStatement(statementsByRef, pair.from, 'implication finder pair');
      const to = requireSeedStatement(statementsByRef, pair.to, 'implication finder pair');
      await attestImplication(
        clients,
        simulation.contracts.implications,
        from.cid,
        to.cid,
        '0x0000000000000000000000000000000000000000000000000000000000000000'
      );
    }
    console.log(`Replayed ${seedWorkerOutputs.implicationFinder.pairs.length} pre-generated implication-finder pairs.`);
  }

  const collection = {
    kind: 'curated-collection',
    schemaVersion: 1,
    nudger,
    publishedAt,
    stream: seedWorkerOutputs.explorerCollection.stream,
    entries: curatedEntries,
  };
  const collectionCid = await uploadToIPFS(ipfsConfig, collection);
  const collectionHash = await clients.walletClient.writeContract({
    address: nudgePublicationsAddress,
    abi: NudgePublicationsAbi,
    functionName: 'publishNudgeBatch',
    args: [cidToBytes32(collectionCid)],
    chain: clients.walletClient.chain,
    account: clients.walletClient.account!,
  });
  await clients.publicClient.waitForTransactionReceipt({ hash: collectionHash });
  console.log(`Published explorer collection (${curatedEntries.length} entries): ${collectionCid}`);

  const nudges = seedWorkerOutputs.nudgeBatch.nudges.map((nudge) => {
    const target = requireSeedStatement(statementsByRef, nudge.target, 'nudge target');
    const suggested = requireSeedStatement(statementsByRef, nudge.suggested, 'nudge suggestion');
    return {
      targetStatementCid: target.cid,
      suggestedStatementCid: suggested.cid,
      reason: nudge.reason,
      confidence: nudge.confidence,
    };
  });

  if (nudges.length > 0) {
    const nudgeBatch = {
      kind: 'nudge-batch',
      schemaVersion: 1,
      nudger,
      publishedAt,
      nudges,
      revocations: [],
    };
    const batchCid = await uploadToIPFS(ipfsConfig, nudgeBatch);
    const batchHash = await clients.walletClient.writeContract({
      address: nudgePublicationsAddress,
      abi: NudgePublicationsAbi,
      functionName: 'publishNudgeBatch',
      args: [cidToBytes32(batchCid)],
      chain: clients.walletClient.chain,
      account: clients.walletClient.account!,
    });
    await clients.publicClient.waitForTransactionReceipt({ hash: batchHash });
    console.log(`Published nudge batch (${nudges.length} nudges): ${batchCid}`);
  }

  console.log(`Seed worker outputs published by trusted local nudger ${nudger}.`);
}

// One per PROJECT_SEED_METADATA template, so every seeded storyline (including the
// local public-goods one) gets a deterministic alignment attestation.
const DETERMINISTIC_SEED_PROJECT_ALIGNMENT_COUNT = SEED_PROJECT_TEMPLATE_COUNT;

async function publishSeedProjectAlignments(simulation: SimulationRunner): Promise<void> {
  if (!simulation.contracts.alignmentAttestations) {
    console.warn('AlignmentAttestations contract not configured — skipping seed project alignments.');
    return;
  }
  if (!simulation.fundingDelegation) {
    console.warn('Funding/delegation actions not initialized — skipping seed project alignments.');
    return;
  }

  console.log('\n=== Publishing deterministic seed project alignments ===\n');

  const statementsByRef = await mapSeedStatementsToUploadedCids(simulation.statements);
  if (statementsByRef.size === 0) {
    console.warn('No formal seed statements with CIDs available — skipping seed project alignments.');
    return;
  }

  while (simulation.fundingDelegation.createdProjects.length < DETERMINISTIC_SEED_PROJECT_ALIGNMENT_COUNT) {
    const projectOwner = simulation.users[simulation.fundingDelegation.createdProjects.length % simulation.users.length];
    const result = await simulation.fundingDelegation.createProject(projectOwner);
    if (!result.success) {
      throw new Error(`Failed to create deterministic seed project: ${result.error}`);
    }
    simulation.recordAction('createSeedProject', projectOwner, {
      project: result.project,
      projectKind: result.project.seedProjectKind,
    }, result.receipt);
  }

  const attester = simulation.users[0];
  const clients = simulation.getClientsForUser(attester);
  let published = 0;

  for (const project of simulation.fundingDelegation.createdProjects.slice(0, DETERMINISTIC_SEED_PROJECT_ALIGNMENT_COUNT)) {
    const alignmentRef = getSeedProjectAlignmentRef(project.seedProjectIndex);
    const statement = statementsByRef.get(getSeedStatementRefKey(alignmentRef));
    if (!statement) {
      console.warn(
        `Skipping seed alignment for ${alignmentRef.statementId} — statement not in this seed.`,
      );
      continue;
    }
    const hash = await attestAlignment(
      clients,
      simulation.contracts.alignmentAttestations,
      project.assuranceContract,
      statement.cid,
      PROJECT_ALIGNMENT_TOPIC,
    );
    const receipt = await clients.publicClient.getTransactionReceipt({ hash });
    simulation.recordAction('seedProjectAlignment', attester, {
      project: project.assuranceContract,
      projectKind: project.seedProjectKind,
      statement: statement.cid,
      statementRef: alignmentRef,
    }, receipt);
    published++;
  }

  console.log(`Published ${published} deterministic seed project alignment attestations.`);
}

const DETERMINISTIC_SEED_PROJECT_SUCCESS_COUNT = 2;
const SEED_PROJECT_SUCCESS_ATTESTER_COUNT = 3;
const SEED_PROJECT_SUCCESS_FUND_COUNT = 3;

/**
 * Publish deterministic success attestations for a couple of the seed projects so the
 * Aligning cause board's "Successful" tab has indexed data to render end-to-end.
 *
 * Each chosen seed project is funded from the primary market (so it has outstanding,
 * un-burnt receipts — the Successful-tab filter is `outstandingReceipts > 0`) and then
 * attested as successful by a small pool of distinct attesters anchored to the same cause
 * statement used for its alignment attestation. The attester pool is drawn from users past
 * the alignment-attester and project-owner range so no project self-attests.
 */
async function publishSeedProjectSuccesses(simulation: SimulationRunner): Promise<void> {
  if (!simulation.contracts.alignmentAttestations) {
    console.warn('AlignmentAttestations contract not configured — skipping seed project successes.');
    return;
  }
  if (!simulation.fundingDelegation) {
    console.warn('Funding/delegation actions not initialized — skipping seed project successes.');
    return;
  }

  const createdProjects = simulation.fundingDelegation.createdProjects;
  const attesterPoolStart = DETERMINISTIC_SEED_PROJECT_ALIGNMENT_COUNT + DETERMINISTIC_SEED_PROJECT_SUCCESS_COUNT;
  const requiredUserCount = attesterPoolStart + SEED_PROJECT_SUCCESS_ATTESTER_COUNT;
  if (createdProjects.length < DETERMINISTIC_SEED_PROJECT_SUCCESS_COUNT) {
    console.warn(`Not enough seed projects (${createdProjects.length}) — skipping seed project successes.`);
    return;
  }
  if (simulation.users.length < requiredUserCount) {
    console.warn(`Not enough users (${simulation.users.length}) to fund and attest seed project successes — skipping.`);
    return;
  }

  console.log('\n=== Publishing deterministic seed project success attestations ===\n');

  const statementsByRef = await mapSeedStatementsToUploadedCids(simulation.statements);
  if (statementsByRef.size === 0) {
    console.warn('No formal seed statements with CIDs available — skipping seed project successes.');
    return;
  }

  let funded = 0;
  let published = 0;

  for (let i = 0; i < DETERMINISTIC_SEED_PROJECT_SUCCESS_COUNT; i++) {
    const project = createdProjects[i];
    if (!project.tokenIds || project.tokenIds.length === 0) {
      console.warn(`Seed project ${i} has no tokens — skipping success seeding for it.`);
      continue;
    }

    // Fund the project so it has outstanding (un-burnt) receipts, which the Successful tab requires.
    const buyer = simulation.users[attesterPoolStart - DETERMINISTIC_SEED_PROJECT_SUCCESS_COUNT + i];
    const tokenId = project.tokenIds[0];
    const fundResult = await simulation.fundingDelegation.purchaseFromPrimaryMarket(
      buyer,
      project,
      tokenId,
      SEED_PROJECT_SUCCESS_FUND_COUNT,
    );
    if (!fundResult.success) {
      console.warn(`Failed to fund seed project ${i} for success seeding: ${fundResult.error}`);
      continue;
    }
    simulation.recordAction('seedProjectSuccessFunding', buyer, {
      project: project.assuranceContract,
      projectKind: project.seedProjectKind,
      tokenId,
      count: SEED_PROJECT_SUCCESS_FUND_COUNT,
    }, fundResult.receipt);
    funded++;

    // Attest success from a small pool of distinct attesters (none are the project owner or buyer).
    const successRef = getSeedProjectAlignmentRef(project.seedProjectIndex);
    const statement = statementsByRef.get(getSeedStatementRefKey(successRef));
    if (!statement) {
      console.warn(
        `Skipping seed success attestations for ${successRef.statementId} — statement not in this seed.`,
      );
      continue;
    }
    for (let a = 0; a < SEED_PROJECT_SUCCESS_ATTESTER_COUNT; a++) {
      const attester = simulation.users[attesterPoolStart + a];
      const clients = simulation.getClientsForUser(attester);
      const hash = await attestSuccess(
        clients,
        simulation.contracts.alignmentAttestations,
        project.assuranceContract,
        statement.cid,
        PROJECT_ALIGNMENT_TOPIC,
      );
      const receipt = await clients.publicClient.getTransactionReceipt({ hash });
      simulation.recordAction('seedProjectSuccess', attester, {
        project: project.assuranceContract,
        projectKind: project.seedProjectKind,
        statement: statement.cid,
        statementRef: successRef,
      }, receipt);
      published++;
    }
  }

  console.log(`Funded ${funded} seed projects and published ${published} deterministic seed project success attestations.`);
}

async function seedLeaderboardActivity(simulation: SimulationRunner, primaryStatementCid?: string): Promise<void> {
  if (!simulation.fundingDelegation) {
    console.warn('Funding/delegation actions not initialized — skipping leaderboard activity.');
    return;
  }

  const statementsByRef = await mapSeedStatementsToUploadedCids(simulation.statements);
  const extraCids: string[] = [];
  for (let i = 0; i < DETERMINISTIC_SEED_PROJECT_ALIGNMENT_COUNT; i++) {
    const ref = getSeedProjectAlignmentRef(i);
    const statement = statementsByRef.get(getSeedStatementRefKey(ref));
    if (statement?.cid && statement.cid !== primaryStatementCid) {
      extraCids.push(statement.cid);
    }
  }
  const statementCids = [
    ...(primaryStatementCid ? [primaryStatementCid] : []),
    ...extraCids,
  ];

  await publishSeedLeaderboardActivity({
    projects: simulation.fundingDelegation.createdProjects.map((project) => ({
      assuranceContract: project.assuranceContract,
      erc1155: project.erc1155,
      tokenIds: project.tokenIds,
      prices: project.prices,
    })),
    statementCids,
  });
}

// Main execution
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const numUsers = parseInt(args.find(a => !a.startsWith('--')) ?? '50');
  const numRounds = parseInt(args.find((a, i) => i > 0 && !args[i-1].startsWith('--') && !a.startsWith('--')) ?? '5');
  const runAttacks = args.includes('--attacks');
  const runInvariants = args.includes('--invariants');
  const skipInvariants = args.includes('--skip-invariants');
  const usePreGenerated = !args.includes('--no-pregenerated');
  const useHardhatAccounts = args.includes('--use-hardhat-accounts');
  const statementLimitArg = args.find(a => a.startsWith('--statement-limit='));
  const maxActionsArg = args.find(a => a.startsWith('--max-actions-per-user='));
  const universeArg = args.find(a => a.startsWith('--universe='));
  const publishSeedWorkerOutputsFlag = args.includes('--publish-seed-worker-outputs');
  const testnetRun = args.includes('--testnet-run');
  const statementLimit = statementLimitArg ? parseInt(statementLimitArg.split('=')[1]) : undefined;
  const maxActionsPerUserPerRound = maxActionsArg ? parseInt(maxActionsArg.split('=')[1]) : undefined;
  const universePath = universeArg ? universeArg.split('=')[1] : undefined;

  if (testnetRun && (Number(process.env.CHAIN_ID) !== 84532 || numUsers > 10 || numRounds > 2 || (maxActionsPerUserPerRound ?? 99) > 3)) {
    throw new Error('Base Sepolia test-data runs require CHAIN_ID=84532, at most 10 users, 2 rounds, and --max-actions-per-user=3 or less.');
  }
  const simulation = new SimulationRunner({ numUsers, numRounds, statementLimit, maxActionsPerUserPerRound, universePath, testnetRun });
  simulation.usePreGeneratedAttestations = usePreGenerated;
  simulation.useHardhatAccounts = useHardhatAccounts;

  await simulation.initialize(numUsers);
  await simulation.runSimulation(numRounds);

  if (publishSeedWorkerOutputsFlag) {
    await publishSeedWorkerOutputs(simulation);
  }

  if (!testnetRun) {
  // Always land the local-food-systems plank + alignments, including on
  // `--seed=tiny` (nightly wipe). Worker-output publication remains optional.
  const localFoodPlankCid = await ensureMappedSeedStatement(
    simulation,
    SEED_CONTENT_ALIGNMENT_REF,
  );
  if (!localFoodPlankCid) {
    console.warn('Could not resolve seed local-food-systems plank.');
  }

  await publishSeedProjectAlignments(simulation);
  await publishSeedProjectSuccesses(simulation);
  await seedLeaderboardActivity(simulation, localFoodPlankCid);

  // Generate content-funding on-chain state (deterministic scenarios).
  const cfAddresses = {
    beneficiaryRegistry: CONTRACT_ADDRESSES.beneficiaryRegistry,
    beneficiaryVerifier: CONTRACT_ADDRESSES.beneficiaryVerifier,
    creatorContractFactory: CONTRACT_ADDRESSES.creatorContractFactory,
    prospectiveContentRoundFactory: CONTRACT_ADDRESSES.prospectiveContentRoundFactory,
    publishedData: CONTRACT_ADDRESSES.publishedData,
    alignmentAttestations: CONTRACT_ADDRESSES.alignmentAttestations,
  };
  if (cfAddresses.beneficiaryRegistry && cfAddresses.beneficiaryVerifier && cfAddresses.creatorContractFactory) {
    try {
      await generateContentFundingScenarios(
        cfAddresses as {
          beneficiaryRegistry: `0x${string}`;
          beneficiaryVerifier: `0x${string}`;
          creatorContractFactory: `0x${string}`;
          prospectiveContentRoundFactory?: `0x${string}`;
          publishedData?: `0x${string}`;
          alignmentAttestations?: `0x${string}`;
        },
        simulation.users,
        localFoodPlankCid ? { statementCid: localFoodPlankCid } : undefined,
      );
    } catch (error) {
      console.warn(
        'Content-funding scenarios failed (often because this chain was already seeded). Continuing so the local-food cause still publishes.',
        error,
      );
    }
  } else {
    console.warn('Content-funding addresses not configured — skipping content-funding scenarios.');
    console.warn('  (Set BENEFICIARY_REGISTRY_ADDRESS, BENEFICIARY_VERIFIER_ADDRESS, CREATOR_CONTRACT_FACTORY_ADDRESS in .env)');
  }

  if (localFoodPlankCid) {
    await publishSeedLocalFoodCause(localFoodPlankCid);
    await publishSeedChristianityCause();
    const alignmentAttestations = CONTRACT_ADDRESSES.alignmentAttestations as `0x${string}` | undefined;
    const contentAttesterKey = (process.env.CONTENT_ATTESTER_PRIVATE_KEY
      ?? simulation.users[0]?.privateKey) as `0x${string}` | undefined;
    if (alignmentAttestations && contentAttesterKey) {
      try {
        await attestSeedMixedContentToPlank(
          alignmentAttestations,
          localFoodPlankCid,
          contentAttesterKey,
        );
      } catch (error) {
        console.warn('Could not attach seed content contracts to the published local-food plank.', error);
      }
    }
  }
  }

  // Run attack scenarios if requested
  if (runAttacks) {
    await simulation.runAttackScenarios();
  }

  // Invariants are opt-out via --skip-invariants (tiny and small local seeds pass that).
  // --invariants is accepted as an explicit request; it is the default when skip is absent.
  if (skipInvariants && !runInvariants) {
    console.log('\nSkipping invariant checks (--skip-invariants).');
  } else {
    await simulation.runInvariantChecks();
  }

  await simulation.saveResults();
}

// Run if called directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

export { SimulationRunner };
