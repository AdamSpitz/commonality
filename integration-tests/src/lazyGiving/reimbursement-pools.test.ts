import assert from 'node:assert/strict';
import { AssuranceContractAbi, ProjectFactoryAbi } from '@commonality/sdk/abis';
import { createProject, buyProjectTokens, donateRetroactive, getProjectReimbursementSnapshot,
  claimIdentityProceeds, forgoAllReimbursement } from '@commonality/sdk/lazy-giving';
import { uploadToIPFS } from '@commonality/sdk/utils';
import { waitForIndexerToSyncToTxHash } from '@commonality/sdk/indexer-sync';
import { createIsolatedWriteClients } from '../utils/setup.js';
import { createActionTestingMachinery } from '../actions/action-machinery.js';
import type { Address } from 'viem';

describe('Reimbursement pool event-cache integration', () => {
  it('indexes frozen-share reimbursement and refuses forgo after the first repayment', async function () {
    this.timeout(60_000);
    const machinery = createActionTestingMachinery();
    const rpc = process.env.RPC_URL || 'http://localhost:8545';
    const creator = createIsolatedWriteClients('pool-events',0,rpc);
    const scout = createIsolatedWriteClients('pool-events',1,rpc);
    const donor = createIsolatedWriteClients('pool-events',2,rpc);
    const metadata = await uploadToIPFS(machinery.ipfsConfig,{ title: 'Pool event replay' });
    const block = await creator.publicClient.getBlock();
    const { projectDetails, hash } = await createProject(creator,
      { address: process.env.PROJECT_FACTORY_ADDRESS as Address, abi: ProjectFactoryAbi },
      { metadataURI: '', contractURI: '', owner: creator.account, recipient: creator.account,
        paymentToken: process.env.PAYMENT_TOKEN_ADDRESS as Address,
        threshold: 10n, deadline: block.timestamp + 86400n, projectMetadataCid: metadata,
        tokenIds: [1n], tokenCounts: [20n], tokenPrices: [1n] });
    const contract = { address: projectDetails.assuranceContractAddress, abi: AssuranceContractAbi };
    const sync = (tx: `0x${string}`) => waitForIndexerToSyncToTxHash(machinery,creator.publicClient,tx);
    await sync(hash);
    await sync(await buyProjectTokens(scout,contract,{ buyer: scout.account, tokenAddress: projectDetails.tokenAddress,
      tokenIds: [1n], tokenCounts: [10n], totalCost: 10n }));
    await sync(await donateRetroactive(donor,contract,5n));
    let snapshot = await getProjectReimbursementSnapshot(machinery,contract.address);
    assert.equal(snapshot.project.potState,'open');
    assert.equal(snapshot.project.pot,'10');
    assert.equal(snapshot.project.totalScoutShares,'10');
    assert.equal(snapshot.contributors.find(h=>h.contributor===scout.account.toLowerCase())?.reimbursableAmount,'5');
    assert.equal(snapshot.contributors.find(h=>h.contributor===donor.account.toLowerCase())?.pool1Balance,'5');
    await sync(await claimIdentityProceeds(creator,contract.address));
    await assert.rejects(donateRetroactive(donor,contract,1n));
    await sync(await donateRetroactive(donor,contract,1n,{ requirePotOpen: false }));
    await assert.rejects(forgoAllReimbursement(scout,contract));
    snapshot = await getProjectReimbursementSnapshot(machinery,contract.address);
    assert.equal(snapshot.project.potState,'claimed');
    assert.equal(snapshot.project.pot,'0');
    assert.equal(snapshot.project.totalScoutShares,'10');
    assert.equal(snapshot.project.outstandingReimbursement,'4');
    const holder = snapshot.contributors.find(h=>h.contributor===scout.account.toLowerCase())!;
    const current = await creator.publicClient.readContract({ address: contract.address, abi: AssuranceContractAbi,
      functionName: 'withdrawableReimbursements', args: [scout.account] });
    assert.equal(BigInt(holder.reimbursableAmount),current);
    assert.equal(holder.reimbursableAmount,'6');
  });
});
