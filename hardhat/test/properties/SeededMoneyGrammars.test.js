import { expect } from "chai";
import hre from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const entryPointArtifact = require("@account-abstraction/contracts/artifacts/EntryPoint.json");
const { ethers } = hre;

// Seeded search, not a flaky fuzzer. CI runs the committed seeds only.
// COMMONALITY_EXTRA_SEEDS=1,2 runs more locally.
function committedSeeds(base) {
  const extra = (process.env.COMMONALITY_EXTRA_SEEDS || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => Number(part));
  return [...base, ...extra];
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function unchangedBalance(token, holder, action) {
  const before = await token.balanceOf(holder);
  try {
    await action();
    return true;
  } catch {
    expect(await token.balanceOf(holder)).to.equal(before);
    return false;
  }
}

describe("Seeded money grammars", function () {
  // 0xa11ce: refuse-after-success. 0x0dd1: warp into failure before reimbursement.
  // 0x5eed: buy-heavy, same family as the assurance walk.
  for (const seed of committedSeeds([0x5eed, 0xa11ce, 0x0dd1])) {
    it(`assurance seed ${seed}: stage-gated actions conserve pot plus reimbursement float`, async function () {
      const [owner, recipient, alice, bob] = await ethers.getSigners();
      const holders = [alice, bob, owner];
      const random = mulberry32(seed);
      const token = await (await ethers.getContractFactory("PremintingERC20")).deploy(owner.address, "PAY", "PAY", "");
      const receipts = await (await ethers.getContractFactory("PremintingERC1155")).deploy(owner.address, "", "");
      const pool = await (await ethers.getContractFactory("MultiERC1155AssuranceContract")).deploy(
        owner.address, recipient.address, token.target, receipts.target, "",
      );
      const condition = await (await ethers.getContractFactory("MockWorkCondition")).deploy();
      await pool.setCondition(condition.target);
      await pool.setPricesERC1155([1], [10]);
      await receipts.mintBatch(pool.target, [1], [1000]);
      await receipts.setReceiptTransferBridge(pool.target, true);
      const minted = 10_000n;
      for (const h of [owner, recipient, ...holders]) {
        await token.mint(h.address, minted);
        await token.connect(h).approve(pool.target, ethers.MaxUint256);
        await receipts.connect(h).setApprovalForAll(pool.target, true);
      }
      const watched = [owner, recipient, alice, bob, pool];

      async function conserved() {
        let wallets = 0n;
        for (const h of [owner, recipient, alice, bob]) wallets += await token.balanceOf(h.address);
        const pot = await pool.pot();
        const reimbursed = await pool.totalReimbursed();
        let withdrawn = 0n;
        for (const h of holders) withdrawn += await pool.reimbursementsWithdrawn(h.address);
        const balance = await token.balanceOf(pool.target);
        // Reimburser cash is outside pot. Dust may remain; it must not go negative.
        expect(balance).to.be.gte(pot + (reimbursed - withdrawn));
        expect(wallets + balance).to.equal(minted * 5n);
        const stage = await pool.effectiveStage();
        if (stage === 0n) {
          await expect(pool.connect(recipient).claim()).to.be.reverted;
          expect(await token.balanceOf(pool.target)).to.equal(balance);
        }
      }

      for (let step = 0; step < 24; step += 1) {
        const who = holders[Math.floor(random() * holders.length)];
        const roll = random();
        if (roll < 0.28) {
          await unchangedBalance(token, pool, () => pool.connect(who).buyERC1155(who.address, receipts.target, [1], [1], "0x"));
        } else if (roll < 0.45) {
          await unchangedBalance(token, pool, () => pool.connect(who).donateNormallyERC1155(who.address, receipts.target, [1], [1], "0x"));
        } else if (roll < 0.55) {
          await unchangedBalance(token, pool, () => pool.connect(who).forgoReimbursement(1));
        } else if (roll < 0.68) {
          await condition.setOutcome(true, false);
          await unchangedBalance(token, pool, () => pool.connect(who).reimburse(who.address, 3, true));
        } else if (roll < 0.76) {
          await unchangedBalance(token, pool, () => pool.connect(who).refundERC1155(who.address, receipts.target, [1], [1], "0x"));
        } else if (roll < 0.84) {
          await unchangedBalance(token, pool, () => pool.connect(recipient).claim());
        } else if (roll < 0.9) {
          await unchangedBalance(token, pool, () => pool.connect(recipient).refuse());
        } else if (roll < 0.95) {
          await unchangedBalance(token, pool, () => pool.connect(who).withdrawReimbursement());
        } else {
          await condition.setOutcome(false, true);
          await time.increase(2);
        }
        await conserved();
      }
    });
  }

  // 0x71ee: cancel-heavy. 0x71ef: execute-after-warp. Deadline must stay the stored one.
  for (const seed of committedSeeds([0x71ed, 0x71ee, 0x71ef])) {
    it(`notes seed ${seed}: per-token conservation; a later delay edit does not move a deadline`, async function () {
      const [alice, bob, seller] = await ethers.getSigners();
      const random = mulberry32(seed);
      const payment = await (await ethers.getContractFactory("PremintingERC20")).deploy(seller.address, "PAY", "PAY", "");
      const minted = ethers.parseEther("1000");
      await payment.connect(seller).mint(alice.address, minted);
      const factory = await (await ethers.getContractFactory("AssuranceContractFactory")).deploy();
      const notes = await (await ethers.getContractFactory("DelegatableNotes")).deploy(await factory.getAddress());
      const receipts = await (await ethers.getContractFactory("PremintingERC1155")).deploy(seller.address, "", "");
      const created = await (await factory.createAssuranceContract(
        seller.address, seller.address, payment.target, receipts.target, "cid",
      )).wait();
      const marketAddress = created.logs.find((log) => log.fragment?.name === "LazyGivingAssuranceContractCreated").args[0];
      const market = await ethers.getContractAt("MultiERC1155AssuranceContract", marketAddress);
      const deadline = (await ethers.provider.getBlock("latest")).timestamp + 86400;
      const condition = await (await ethers.getContractFactory("ValueThresholdCondition")).deploy(
        marketAddress, ethers.parseEther("100"), deadline,
      );
      await market.connect(seller).setCondition(condition.target);
      await receipts.connect(seller).mintBatch(marketAddress, [1], [100]);
      const price = ethers.parseEther("0.1");
      await market.connect(seller).setPricesERC1155([1], [price]);
      await receipts.connect(seller).setReceiptTransferBridge(marketAddress, true);
      await payment.connect(alice).approve(notes.target, minted);
      const open = [];
      const storedDeadline = new Map();

      async function conserved() {
        const sum = (await payment.balanceOf(alice.address))
          + (await payment.balanceOf(seller.address))
          + (await payment.balanceOf(notes.target))
          + (await payment.balanceOf(marketAddress));
        expect(sum).to.equal(minted);
      }

      for (let step = 0; step < 16; step += 1) {
        const roll = random();
        if (roll < 0.3 && open.length < 4) {
          const id = await notes.connect(alice).deposit.staticCall(payment.target, 0, 0, price);
          await notes.connect(alice).deposit(payment.target, 0, 0, price);
          await notes.connect(alice).delegateWithDelay(id, bob.address, price, 100);
          open.push(id);
        } else if (roll < 0.5 && open.length > 0) {
          const id = open[Math.floor(random() * open.length)];
          await unchangedBalance(payment, notes, () => notes.connect(bob).scheduleSpend(id, marketAddress, receipts.target, 1, 1));
          const pending = await notes.pendingSpends(id);
          if (pending.exists) storedDeadline.set(id, pending.deadline);
        } else if (roll < 0.65 && open.length > 0) {
          const id = open[0];
          await notes.connect(alice).setSpendDelay(id, 10);
          if (storedDeadline.has(id) && (await notes.pendingSpends(id)).exists) {
            expect(await notes.effectivePendingSpendDeadline(id)).to.equal(storedDeadline.get(id));
          }
        } else if (roll < 0.8 && open.length > 0) {
          await time.increase(50);
          await unchangedBalance(payment, notes, () => notes.connect(bob).executeScheduledSpend(open[0]));
        } else if (open.length > 0) {
          const id = open.pop();
          await unchangedBalance(payment, notes, () => notes.connect(alice).cancelScheduledSpend(id));
          await unchangedBalance(payment, notes, () => notes.connect(alice).revoke(id));
          await unchangedBalance(payment, notes, () => notes.connect(alice).reclaimFunds(id));
        }
        await conserved();
      }
    });
  }

  for (const seed of committedSeeds([0xc0ffee, 0xc0ffef, 0xc0fff0])) {
    it(`content seed ${seed}: payment-token conservation; an unlocked funded campaign fails at the deadline`, async function () {
      const [owner, alice, thirdParty] = await ethers.getSigners();
      const random = mulberry32(seed);
      const payment = await (await ethers.getContractFactory("PremintingERC20")).deploy(owner.address, "PAY", "PAY", "");
      const minted = ethers.parseEther("100");
      for (const s of [owner, alice, thirdParty]) await payment.mint(s.address, minted);
      const registry = await (await ethers.getContractFactory("ContentRegistry")).deploy();
      const identity = await (await ethers.getContractFactory("BeneficiaryIdentity")).deploy(
        await (await (await ethers.getContractFactory("MockBeneficiaryVerifier")).deploy()).getAddress(),
      );
      const channels = await (await ethers.getContractFactory("BeneficiaryRegistry")).deploy(identity.target);
      const escrow = await (await ethers.getContractFactory("BeneficiaryEscrow")).deploy(channels.target);
      const tokenRegistry = await ethers.deployContract("PaymentTokenRegistry", [owner.address]);
      await tokenRegistry.allow(payment.target);
      const factory = await (await ethers.getContractFactory("CreatorAssuranceContractFactory")).deploy(
        registry.target,
        channels.target,
        escrow.target,
        await (await (await ethers.getContractFactory("PremintingERC1155Factory")).deploy()).getAddress(),
        await (await (await ethers.getContractFactory("ValueThresholdConditionFactory")).deploy()).getAddress(),
        tokenRegistry.target,
        ":",
        await (await ethers.deployContract("CreatorAssuranceDeployer")).getAddress(),
      );
      await registry.transferOwnership(factory.target);
      const price = ethers.parseEther("1");
      const now = (await ethers.provider.getBlock("latest")).timestamp;
      const channel = `twitter:uid:grammar-${seed}`;
      const params = {
        channelId: ethers.id(channel),
        channelCanonicalId: channel,
        contentSuffixes: ["post"],
        supplies: [5],
        prices: [price],
        threshold: price * 3n,
        deadline: now + 10 * 86400,
        metadataCid: "ipfs://g",
        erc1155MetadataUri: "ipfs://{id}",
        erc1155ContractUri: "ipfs://c",
        initialPurchaseIndices: [0],
        initialPurchaseCounts: [1],
        paymentToken: payment.target,
      };
      await payment.connect(thirdParty).approve(factory.target, price);
      const created = await (await factory.connect(thirdParty).createThirdPartyContract(params)).wait();
      const address = created.logs.find((log) => log.fragment?.name === "CreatorContractCreatedV2").args.contractAddress;
      const ac = await ethers.getContractAt("CreatorAssuranceContract", address);
      const receiptToken = await ethers.getContractAt("PremintingERC1155", await factory.contractERC1155(address));
      const contentId = ethers.toBigInt(ethers.id(`${channel}:post`));
      await payment.connect(alice).approve(address, minted);
      await payment.connect(thirdParty).approve(address, minted);

      async function conserved() {
        const sum = (await payment.balanceOf(owner.address))
          + (await payment.balanceOf(alice.address))
          + (await payment.balanceOf(thirdParty.address))
          + (await payment.balanceOf(address))
          + (await payment.balanceOf(escrow.target));
        expect(sum).to.equal(minted * 3n);
      }

      for (let step = 0; step < 8; step += 1) {
        const buyer = random() < 0.5 ? alice : thirdParty;
        if (random() < 0.7) {
          await unchangedBalance(payment, ac, () => ac.connect(buyer).buyERC1155(buyer.address, receiptToken.target, [contentId], [1], "0x"));
        } else {
          await receiptToken.connect(buyer).setApprovalForAll(address, true);
          await unchangedBalance(payment, ac, () => ac.connect(buyer).refundERC1155(buyer.address, receiptToken.target, [contentId], [1], "0x"));
        }
        await conserved();
      }
      await time.increaseTo(params.deadline);
      await expect(ac.connect(alice).buyERC1155(alice.address, receiptToken.target, [contentId], [1], "0x")).to.be.reverted;
      expect(await ac.hasFailed()).to.equal(true);
      await conserved();
    });
  }

  for (const seed of committedSeeds([0xb0b, 0xb0c, 0xb0d])) {
    it(`prospective seed ${seed}: burn reverts before success; claim pays the current payout`, async function () {
      const [owner, creator, alice, bob] = await ethers.getSigners();
      const random = mulberry32(seed);
      const channel = "twitter:uid:creator";
      const channelId = ethers.id(channel);
      const payment = await (await ethers.getContractFactory("PremintingERC20")).deploy(owner.address, "PAY", "PAY", "");
      await payment.mint(alice.address, 100n);
      const channels = await (await ethers.getContractFactory("ProspectiveBeneficiaryRegistryHarness")).deploy();
      await channels.setChannel(channelId, creator.address, true);
      const registry = await (await ethers.getContractFactory("ContentRegistry")).deploy();
      const authority = await (await ethers.getContractFactory("RegistrarAuthorityHarness")).deploy(registry.target);
      await registry.transferOwnership(authority.target);
      const tokenRegistry = await ethers.deployContract("PaymentTokenRegistry", [owner.address]);
      await tokenRegistry.allow(payment.target);
      const factory = await (await ethers.getContractFactory("ProspectiveContentRoundFactory")).deploy(
        channels.target,
        registry.target,
        await (await (await ethers.getContractFactory("ValueThresholdConditionFactory")).deploy()).getAddress(),
        tokenRegistry.target,
        authority.target,
        await (await (await ethers.getContractFactory("ProspectiveRoundDeploymentHelper")).deploy()).getAddress(),
        await (await (await ethers.getContractFactory("MaterializedContentDeploymentHelper")).deploy()).getAddress(),
      );
      await authority.setFactory(factory.target);
      const now = (await ethers.provider.getBlock("latest")).timestamp;
      const params = [channelId, channel, 1n, 100n, 1n, 10n, now + 1000, "ipfs://r", "ipfs://{id}", "ipfs://c", payment.target];
      const roundAddress = await factory.connect(creator).createProspectiveRound.staticCall(params);
      await factory.connect(creator).createProspectiveRound(params);
      const round = await ethers.getContractAt("ProspectiveContentAssuranceContract", roundAddress);
      const receipt = await ethers.getContractAt("ProspectiveContentTokens", await factory.receiptTokenByRound(roundAddress));
      await payment.connect(alice).approve(roundAddress, 100n);

      async function conserved() {
        const sum = (await payment.balanceOf(alice.address))
          + (await payment.balanceOf(creator.address))
          + (await payment.balanceOf(bob.address))
          + (await payment.balanceOf(roundAddress));
        expect(sum).to.equal(100n);
      }

      for (let step = 0; step < 4; step += 1) {
        if (random() < 0.7) {
          await unchangedBalance(payment, round, () => round.connect(alice).buyERC1155(alice.address, receipt.target, [1], [1], "0x"));
        }
        await expect(receipt.connect(alice).safeTransferFrom(alice.address, bob.address, 1, 1, "0x")).to.be.reverted;
        if ((await receipt.balanceOf(alice.address, 1)) > 0n) {
          await expect(receipt.connect(alice).burn(alice.address, 1, 1)).to.be.reverted;
          expect(await receipt.balanceOf(alice.address, 1)).to.be.gt(0n);
        }
        await conserved();
      }
      await channels.setChannel(channelId, bob.address, true);
      const before = await payment.balanceOf(bob.address);
      if ((await round.pot()) >= 10n) {
        await round.connect(bob).claim();
        expect(await payment.balanceOf(bob.address)).to.be.gt(before);
        expect(await payment.balanceOf(creator.address)).to.equal(0n);
      } else {
        await expect(round.connect(creator).claim()).to.be.reverted;
      }
      await conserved();
    });
  }

  // 0x6a5: tight call gas (failed op). 0x6a6: large unused gas. 0x6a7: second op in the bundle.
  // These three can fail with EntryPoint AA33 under `npm run hardhat:coverage` because that
  // tool rewrites the contracts. They pass under `npm run hardhat:test:raw`. Do not skip them,
  // mark them expected, or loosen the assertion to make the coverage run green.
  for (const seed of committedSeeds([0x6a5, 0x6a6, 0x6a7])) {
    it(`gas seed ${seed}: reserved maxCost is not reusable and surplus excludes tank balances`, async function () {
      const [owner, sponsorA, sponsorB] = await ethers.getSigners();
      const random = mulberry32(seed);
      const ep = await new ethers.ContractFactory(entryPointArtifact.abi, entryPointArtifact.bytecode, owner).deploy();
      const account = await (await ethers.getContractFactory("GasTankTestAccount")).deploy();
      const tank = await (await ethers.getContractFactory("DeployerGasTank")).deploy(
        ethers.Wallet.createRandom().address, ethers.parseEther("1"), 3600, 0,
      );
      await tank.setAllowedAccountCodehash(ethers.keccak256(await ethers.provider.getCode(account)), true);
      const face = await (await ethers.getContractFactory("DeployerGasTankPaymaster")).deploy(ep, tank);
      await tank.addPaymasterFace(face);
      const anchorA = ethers.Wallet.createRandom().address;
      const anchorB = ethers.Wallet.createRandom().address;
      await tank.connect(sponsorA).enroll(anchorA);
      await tank.connect(sponsorB).enroll(anchorB);
      await tank.fundTank(sponsorA.address, { value: ethers.parseEther("0.01") });
      await tank.fundTank(sponsorB.address, { value: ethers.parseEther("0.01") });
      await ep.depositTo(face, { value: ethers.parseEther("0.05") });
      const buy = new ethers.Interface(["function buyERC1155(address,address,uint256[],uint256[],bytes)"]);
      let nonce = 0;
      const op = (anchor, callGas) => ({
        sender: account.target,
        nonce: nonce++,
        initCode: "0x",
        callData: account.interface.encodeFunctionData("execute", [
          anchor, 0, buy.encodeFunctionData("buyERC1155", [account.target, sponsorA.address, [1], [1], "0x"]),
        ]),
        accountGasLimits: ethers.solidityPacked(["uint128", "uint128"], [100000, callGas]),
        preVerificationGas: 50000,
        gasFees: ethers.solidityPacked(["uint128", "uint128"], [ethers.parseUnits("1", "gwei"), ethers.parseUnits("2", "gwei")]),
        paymasterAndData: ethers.solidityPacked(
          ["address", "uint128", "uint128", "address"],
          [face.target, 300000, 150000, anchor],
        ),
        signature: "0x",
      });
      const callGas = seed === 0x6a5 ? 1000 : 200000 + Math.floor(random() * 1000);
      const ops = seed === 0x6a7
        ? [op(anchorA, callGas), op(anchorA, callGas), op(anchorB, callGas)]
        : [op(anchorA, callGas), op(anchorB, callGas)];
      const before = await tank.tankBalance(sponsorA.address);
      await (await ep.handleOps(ops, owner.address)).wait();
      expect(await tank.tankBalance(sponsorA.address)).to.be.lt(before);
      const custody = (await ethers.provider.getBalance(tank.target)) + (await ep.balanceOf(face));
      expect(custody).to.be.gte(await tank.totalTankBalance());
      await expect(tank.connect(sponsorA).withdrawQuotedGasSurplus(sponsorA.address)).to.be.reverted;
      expect(await tank.totalTankBalance()).to.equal(
        (await tank.tankBalance(sponsorA.address)) + (await tank.tankBalance(sponsorB.address)),
      );
      const custodyAfter = (await ethers.provider.getBalance(tank.target)) + (await ep.balanceOf(face));
      expect(custodyAfter).to.be.gte(await tank.totalTankBalance());
    });
  }

  it("reverts when the named beneficiary payout is not the recipient, and createDirect still works", async function () {
    const [owner, recipient, other] = await ethers.getSigners();
    const registry = await (await ethers.getContractFactory("MockPayoutRegistry")).deploy();
    await registry.setPayout(other.address);
    const tokens = await ethers.deployContract("PaymentTokenRegistry", [owner.address]);
    const payment = await (await ethers.getContractFactory("PremintingERC20")).deploy(owner.address, "PAY", "PAY", "");
    await tokens.allow(payment.target);
    const receipts = await (await ethers.getContractFactory("PremintingERC1155")).deploy(owner.address, "", "");
    const factory = await (await ethers.getContractFactory("FixedControllerFactory")).deploy(registry.target, tokens.target);
    await expect(factory.create(
      owner.address, recipient.address, payment.target, receipts.target, "cid", ethers.id("ben"), registry.target,
    )).to.be.revertedWithCustomError(factory, "InvalidRecipient");
    const directAddress = await factory.createDirect.staticCall(
      owner.address, recipient.address, payment.target, receipts.target, "cid",
    );
    await factory.createDirect(owner.address, recipient.address, payment.target, receipts.target, "cid");
    const direct = await ethers.getContractAt("FixedControllerAssuranceContract", directAddress);
    expect(await factory.isDeployedPrimaryMarket(directAddress)).to.equal(true);
    expect(await direct.recipient()).to.equal(recipient.address);
  });

  it("an unauthorized market does not skip a standing delay", async function () {
    const [alice, bob, seller] = await ethers.getSigners();
    const payment = await (await ethers.getContractFactory("PremintingERC20")).deploy(seller.address, "PAY", "PAY", "");
    const amount = ethers.parseEther("1");
    await payment.connect(seller).mint(alice.address, amount);
    const factory = await ethers.deployContract("AssuranceContractFactory");
    const notes = await (await ethers.getContractFactory("DelegatableNotes")).deploy(await factory.getAddress());
    await payment.connect(alice).approve(notes.target, amount);
    const id = await notes.connect(alice).deposit.staticCall(payment.target, 0, 0, amount);
    await notes.connect(alice).deposit(payment.target, 0, 0, amount);
    await notes.connect(alice).delegateWithDelay(id, bob.address, amount, 3600);
    const attacker = await (await ethers.getContractFactory("MockPrimaryMarket")).deploy();
    const before = await payment.balanceOf(notes.target);
    await expect(notes.connect(bob).purchaseFromPrimaryMarket(
      [{ noteId: id, shares: 1 }], attacker.target, attacker.target, 1, 1,
    )).to.be.revertedWithCustomError(notes, "UnauthorizedMarket");
    expect(await payment.balanceOf(notes.target)).to.equal(before);
    expect((await notes.notes(id)).amount).to.equal(amount);
  });
});
