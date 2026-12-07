import { expect } from 'chai';
import hre from 'hardhat';
import { time, loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { ExactPoolModel } from './helpers/reimbursementPoolsModel.js';
import { tsImport } from 'tsx/esm/api';
const { ethers } = hre;

async function fixture(contractName = 'MultiERC1155AssuranceContract', initialize = true) {
  const [owner, recipient, ...holders] = await ethers.getSigners();
  const token = await (await ethers.getContractFactory('PremintingERC20')).deploy(owner.address, 'Payment', 'PAY', '');
  const receipts = await (await ethers.getContractFactory('PremintingERC1155')).deploy(owner.address, '', '');
  const pool = await (await ethers.getContractFactory(contractName)).deploy(owner.address, recipient.address, token.target, receipts.target, '');
  const condition = await (await ethers.getContractFactory('MockWorkCondition')).deploy();
  if (initialize) await pool.setCondition(condition.target);
  await pool.setPricesERC1155([1, 2], [1, 2]);
  await receipts.mintBatch(pool.target, [1, 2], [2n ** 96n, 100]);
  await receipts.setReceiptTransferBridge(pool.target, true);
  await receipts.renounceOwnership();
  for (const h of [owner, recipient, ...holders]) {
    await token.mint(h.address, 2n ** 97n);
    await token.connect(h).approve(pool.target, ethers.MaxUint256);
    await receipts.connect(h).setApprovalForAll(pool.target, true);
  }
  const scout = (h, amount, buyer = h.address) => pool.connect(h).buyERC1155(buyer, receipts.target, [1], [amount], '0x');
  const donate = (h, amount) => pool.connect(h).donateNormallyERC1155(h.address, receipts.target, [1], [amount], '0x');
  const reimburse = (h, amount, open = true, buyer = h.address) => pool.connect(h).reimburse(buyer, amount, open);
  const succeed = () => condition.setOutcome(true, false);
  return { owner, recipient, holders, token, receipts, pool, condition, scout, donate, reimburse, succeed };
}

describe('Reimbursement pools: Solidity', function () {
  it('rejects every funding path before a nonzero condition is installed', async () => {
    const { holders: [a], pool, token, condition, scout, donate, reimburse } = await fixture('MultiERC1155AssuranceContract', false);
    await expect(pool.setCondition(ethers.ZeroAddress)).to.be.revertedWithCustomError(pool, 'InvalidConditionAddress');
    await expect(scout(a, 10)).to.be.revertedWithCustomError(pool, 'ConditionNotSet');
    await expect(donate(a, 10)).to.be.revertedWithCustomError(pool, 'ConditionNotSet');
    await expect(reimburse(a, 10)).to.be.revertedWithCustomError(pool, 'ConditionNotSet');
    expect(await pool.totalPaid()).to.equal(0);
    expect(await token.balanceOf(pool.target)).to.equal(0);
    await pool.setCondition(condition.target);
    await scout(a, 10);
    await donate(a, 5);
    await expect(pool.setCondition(condition.target)).to.be.revertedWithCustomError(pool, 'PaymentsAlreadyRecorded');
    expect(await pool.pot()).to.equal(15);
  });

  for (const custodyExit of [false, true]) {
    it(`preserves the entire claim on an underfunded ${custodyExit ? 'custody' : 'combined'} redemption`, async () => {
      const { recipient, holders: [a], pool, token, scout, donate, reimburse, succeed } =
        await fixture('ReimbursementPoolTestHarness');
      await scout(a, 100); await donate(a, 40); await succeed(); await reimburse(a, 60);
      await pool.connect(recipient).refuse();
      // 40 unreimbursed scout + 40 donated, or those plus the 60 the reimburser paid.
      const required = custodyExit ? 40n : 140n;
      await pool.setPotForTest(required - 1n);
      const before = await token.balanceOf(a);
      const redeem = () => custodyExit
        ? pool.connect(a).redeemPoolSharesTo(a.address, 100)
        : pool.connect(a).redeemPools();
      await expect(redeem()).to.be.revertedWithCustomError(pool, 'InsufficientRedemptionPot')
        .withArgs(required - 1n, required);
      expect(await token.balanceOf(a)).to.equal(before);
      expect(await pool.pot()).to.equal(required - 1n);
      expect(await pool.scoutShares(a)).to.equal(100);
      expect(await pool.redeemedScoutShares(a)).to.equal(0);
      expect(await pool.reimburserBalance(a)).to.equal(60);
      expect(await pool.donatedBalance(a)).to.equal(40);
      expect(await pool.donatedSupply()).to.equal(40);
      expect(await pool.totalReimbursed()).to.equal(60);
      expect(await pool.withdrawableReimbursements(a)).to.equal(60);
      await pool.setPotForTest(140);
      await redeem();
      expect(await token.balanceOf(a)).to.equal(before + required);
      await pool.connect(a).withdrawReimbursement();
      expect(await token.balanceOf(a)).to.equal(before + required + 60n);
    });
  }

  it('keeps purchase gas independent of the number of scout holders', async () => {
    let f = await loadFixture(fixture);
    await f.scout(f.holders[0], 100); await f.succeed();
    const small = await (await f.reimburse(f.holders[1], 50)).wait();
    f = await loadFixture(fixture);
    for (let i = 0; i < 20; i++) await f.scout(f.owner, 5, ethers.Wallet.createRandom().address);
    await f.succeed();
    const large = await (await f.reimburse(f.holders[1], 50)).wait();
    expect(large.gasUsed).to.be.lte(small.gasUsed + 1000n);
  });

  it('replays actual contract events through the SDK including effective expiry without a release event', async () => {
    const { foldReimbursementPools } = await tsImport('../../sdk/src/subsystems/lazy-giving/pools.ts', import.meta.url);
    const { recipient, holders: [a, b, c], pool, scout, donate, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 3); await scout(b, 4); await donate(c, 2);
    await pool.connect(a).forgoAllReimbursement();
    await succeed();
    await reimburse(c, 2);
    const getFold = async () => {
      const logs = await ethers.provider.getLogs({ address: pool.target, fromBlock: 0, toBlock: 'latest' });
      const events = logs.flatMap(log => {
        const parsed = pool.interface.parseLog(log);
        return parsed ? [{ name: parsed.name, args: Object.fromEntries(parsed.fragment.inputs.map((input, i) => [input.name, parsed.args[i]])),
          blockNumber: BigInt(log.blockNumber), logIndex: log.index }] : [];
      });
      const block = await ethers.provider.getBlock('latest');
      return foldReimbursementPools(pool.target, events, { symbol: 'PAY', decimals: 0, chainId: 31337, address: await pool.paymentToken() }, BigInt(block.timestamp), await pool.unclaimedProceedsWindow());
    };
    let snapshot = await getFold();
    for (const h of [a, b, c]) {
      const position = snapshot.contributors.find(p => p.contributor === h.address.toLowerCase());
      expect(BigInt(position.reimbursableAmount)).to.equal(await pool.withdrawableReimbursements(h));
      expect(BigInt(position.scoutShares)).to.equal(await pool.scoutShares(h));
    }
    await time.increaseTo(await pool.succeededAt() + await pool.unclaimedProceedsWindow());
    snapshot = await getFold();
    expect(snapshot.project.potState).to.equal('released');
    expect(await pool.potState()).to.equal(0);
    for (const h of [c, a, b]) await pool.connect(h).redeemPools();
    if (await pool.withdrawableReimbursements(b) > 0n) await pool.connect(b).withdrawReimbursement();
    snapshot = await getFold();
    expect(BigInt(snapshot.project.pot)).to.equal(await pool.pot());
    expect(snapshot.contributors.every(h => h.redeemableAmount === '0')).to.equal(true);
    await expect(pool.connect(recipient).claim.staticCall()).to.be.reverted;
  });

  it('separates the creator pot, unreimbursed principal and earned withdrawals', async () => {
    const { recipient, holders: [a, b, c], pool, token, scout, donate, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 100); await donate(b, 40); await succeed(); await reimburse(c, 60);
    expect(await pool.pot()).to.equal(140);
    expect(await pool.reimburserBalance(c)).to.equal(60);
    expect(await pool.withdrawableReimbursements(a)).to.equal(60);
    await pool.connect(recipient).refuse();
    for (const h of [c, a, b]) await pool.connect(h).redeemPools();
    expect(await pool.pot()).to.equal(0);
    expect(await pool.reimburserBalance(c)).to.equal(0);
    await pool.connect(a).withdrawReimbursement();
    expect(await token.balanceOf(pool.target)).to.equal(0);
    expect(await pool.withdrawableReimbursements(a)).to.equal(0);
  });

  it('claims once, protects pending payments and permits explicit post-claim reimbursement', async () => {
    const { recipient, holders: [a, b], pool, scout, donate, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 100); await succeed(); await donate(b, 20);
    await pool.connect(recipient).claim();
    await expect(pool.connect(recipient).claim()).to.be.revertedWithCustomError(pool, 'PoolClosed');
    await expect(donate(b, 1)).to.be.reverted;
    await expect(reimburse(b, 30)).to.be.reverted;
    await reimburse(b, 30, false);
    expect(await pool.pot()).to.equal(0);
    await expect(pool.connect(a).forgoAllReimbursement()).to.be.revertedWithCustomError(pool, 'ReimbursementAlreadyStarted');
    expect(await pool.totalScoutShares()).to.equal(100);
    expect(await pool.withdrawableReimbursements(a)).to.equal(30);
  });

  it('blocks scouts on live success, records final success on reimbursement', async () => {
    const { holders: [a, b], pool, receipts, condition, scout, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 10); await succeed();
    await expect(scout(b, 1)).to.be.reverted;
    await reimburse(b, 1);
    await condition.setOutcome(false, true);
    await reimburse(b, 1);
    await expect(pool.noteFailure()).to.be.reverted;
    await expect(pool.connect(a).refundERC1155(a.address, receipts.target, [1], [10], '0x'))
      .to.be.revertedWithCustomError(pool, 'ConditionNotFailed');
    expect(await pool.failureRecorded()).to.equal(false);
    expect(await pool.pot()).to.equal(10);
  });

  it('makes failure terminal and refunds mixed ids after forgo and sponsored purchases', async () => {
    const { holders: [a, b], pool, condition, receipts, scout } = await loadFixture(fixture);
    await scout(a, 7, b.address);
    await pool.connect(a).buyERC1155(b.address, receipts.target, [2], [3], '0x');
    await pool.connect(b).forgoReimbursement(10);
    await condition.setOutcome(false, true);
    expect(await pool.outstandingReimbursementTotal()).to.equal(0);
    await pool.connect(b).refundERC1155(b.address, receipts.target, [1, 2], [3, 1], '0x');
    expect(await pool.failureRecorded()).to.equal(true);
    await condition.setOutcome(true, false);
    await expect(scout(a, 1)).to.be.reverted;
    await expect(pool.noteSuccess()).to.be.reverted;
    await pool.connect(b).refundERC1155(b.address, receipts.target, [1, 2], [4, 2], '0x');
    expect(await pool.pot()).to.equal(0);
    await expect(pool.connect(b).refundERC1155(b.address, receipts.target, [1], [1], '0x')).to.be.reverted;
  });

  it('early refusal immediately enables refunds without condition failure', async () => {
    const { recipient, holders: [a], pool, receipts, condition, scout } = await loadFixture(fixture);
    await scout(a, 10); await pool.connect(recipient).refuse();
    await condition.setOutcome(true, false);
    await pool.connect(a).refundERC1155(a.address, receipts.target, [1], [10], '0x');
    expect(await pool.pot()).to.equal(0);
  });

  it('effective expiry blocks all funding and forgo paths at the exact timestamp before recorded release', async () => {
    const { recipient, holders: [a, b], pool, scout, donate, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 10); await succeed(); await pool.noteSuccess();
    const at = await pool.succeededAt() + await pool.unclaimedProceedsWindow();
    await time.increaseTo(at);
    expect(await pool.potState()).to.equal(0);
    expect(await pool.effectivePotState()).to.equal(2);
    await expect(pool.connect(recipient).claim.staticCall()).to.be.reverted;
    await expect(scout(b, 1)).to.be.reverted;
    await expect(donate(b, 1)).to.be.reverted;
    await expect(reimburse(b, 1)).to.be.reverted;
    await expect(reimburse(b, 1, false)).to.be.reverted;
    await expect(pool.connect(a).forgoReimbursement(1)).to.be.reverted;
    await expect(pool.connect(a).forgoAllReimbursement()).to.be.reverted;
    await expect(pool.connect(a).redeemPools()).to.emit(pool, 'PoolReleased');
    await expect(pool.releaseExpired()).not.to.emit(pool, 'PoolReleased');
    expect(await pool.pot()).to.equal(0);
  });

  it('expiry never releases an already claimed pot', async () => {
    const { recipient, holders: [a, b], pool, scout, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 10); await succeed(); await pool.connect(recipient).claim();
    await time.increaseTo(await pool.succeededAt() + await pool.unclaimedProceedsWindow());
    await reimburse(b, 1, false);
    await expect(pool.connect(a).forgoAllReimbursement()).to.be.revertedWithCustomError(pool, 'ReimbursementAlreadyStarted');
    expect(await pool.effectivePotState()).to.equal(1);
    await expect(pool.releaseExpired()).to.be.reverted;
  });

  it('rejects a zero reimburser, excess lifetime payments, and charges only the remaining shares', async () => {
    const { holders: [a, b], pool, token, receipts, scout, reimburse, succeed } = await loadFixture(fixture);
    await scout(a, 10);
    await expect(receipts.connect(a).safeTransferFrom(a.address, b.address, 1, 1, '0x')).to.be.reverted;
    await succeed();
    await expect(pool.connect(b).reimburse(ethers.ZeroAddress, 2, true)).to.be.revertedWithCustomError(pool, 'ZeroAddress');
    const before = await token.balanceOf(b);
    await reimburse(b, 100);
    expect(before - await token.balanceOf(b)).to.equal(10);
    expect(await pool.totalPaid()).to.equal(20);
  });

  it('handles MAX_TOTAL and a one-unit remainder', async () => {
    const { holders: [a, b], pool, scout, donate, reimburse, succeed } = await loadFixture(fixture);
    const amount = (1n << 95n);
    await scout(a, amount); await succeed(); await reimburse(b, amount - 1n);
    expect(await pool.unreimbursedValue(await pool.scoutShares(a))).to.equal(1);
    await expect(donate(b, 2)).to.be.revertedWithCustomError(pool, 'PaymentLimitExceeded');
    await reimburse(b, 1);
    expect(await pool.withdrawableReimbursements(a)).to.equal(amount);
  });

  it('matches the frozen-share oracle after each step', async () => {
    const { recipient, holders, pool, token, scout, reimburse, succeed } = await loadFixture(fixture);
    const exact = new ExactPoolModel();
    const amounts = [101n, 73n, 39n, 20n];
    for (const [i, amount] of amounts.entries()) {
      await scout(holders[i], amount); exact.scout(i, amount);
    }
    await pool.connect(holders[0]).forgoReimbursement(20n); exact.forgo(0, 20n);
    await succeed(); exact.noteSuccess();
    let seed = 42;
    const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
    let left = exact.totalScoutShares;
    for (let step = 0; step < 12 && left > 0n; step++) {
      const amount = 1n + BigInt(random(Number(left > 30n ? 30n : left)));
      await reimburse(holders[5], amount); exact.reimburse('payer', amount);
      left -= amount;
      exact.assertInvariants();
      expect(await pool.totalScoutShares()).to.equal(exact.totalScoutShares);
      expect(await pool.totalReimbursed()).to.equal(exact.totalReimbursed);
      for (let j = 0; j < 4; j++) {
        expect(await pool.withdrawableReimbursements(holders[j])).to.equal(exact.withdrawable(j));
        expect(await pool.unreimbursedValue(await pool.scoutShares(holders[j]))).to.equal(exact.unreimbursed(exact.holder(j).shares));
      }
    }
    await pool.connect(recipient).refuse(); exact.release();
    for (const i of [3, 0, 2, 1]) {
      await pool.connect(holders[i]).redeemPools(); exact.redeem(i);
      if (exact.withdrawable(i) > 0n) await pool.connect(holders[i]).withdrawReimbursement();
      exact.withdraw(i);
    }
    await pool.connect(holders[5]).redeemPools(); exact.redeem('payer');
    expect(await token.balanceOf(pool.target)).to.equal(exact.cash);
  });
});
