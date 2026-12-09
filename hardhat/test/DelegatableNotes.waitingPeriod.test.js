import { expect } from "chai";
import hre from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

const { ethers } = hre;

describe("DelegatableNotes waiting period", function () {
  let notes, alice, bob, carol, seller, paymentToken, erc1155Token, assuranceContract;

  beforeEach(async function () {
    [alice, bob, carol, seller] = await ethers.getSigners();

    const PremintingERC20 = await ethers.getContractFactory("PremintingERC20");
    paymentToken = await PremintingERC20.deploy(
      seller.address,
      "Delegation Payment Token",
      "DPT",
      "https://example.com/payment-token.json"
    );
    await paymentToken.connect(seller).mint(alice.address, ethers.parseEther("1000"));

    const AssuranceContractFactory = await ethers.getContractFactory("AssuranceContractFactory");
    const assuranceFactory = await AssuranceContractFactory.deploy();
    const DelegatableNotes = await ethers.getContractFactory("DelegatableNotes");
    notes = await DelegatableNotes.deploy(await assuranceFactory.getAddress());

    const PremintingERC1155 = await ethers.getContractFactory("PremintingERC1155");
    erc1155Token = await PremintingERC1155.deploy(
      seller.address,
      "https://example.com/token/{id}.json",
      "https://example.com/contract.json"
    );

    const latestBlock = await ethers.provider.getBlock("latest");
    const deadline = latestBlock.timestamp + 86400;
    const tx = await assuranceFactory.createAssuranceContract(
      seller.address,
      seller.address,
      await paymentToken.getAddress(),
      await erc1155Token.getAddress(),
      "QmTest123"
    );
    const receipt = await tx.wait();
    const acEvent = receipt.logs.find(
      log => log.fragment && log.fragment.name === "LazyGivingAssuranceContractCreated"
    );
    const MultiERC1155AssuranceContract = await ethers.getContractFactory("MultiERC1155AssuranceContract");
    assuranceContract = MultiERC1155AssuranceContract.attach(acEvent.args[0]);
    const ValueThresholdCondition = await ethers.getContractFactory("ValueThresholdCondition");
    const condition = await ValueThresholdCondition.deploy(
      acEvent.args[0],
      ethers.parseEther("100"),
      deadline
    );
    await assuranceContract.connect(seller).setCondition(await condition.getAddress());
    await erc1155Token.connect(seller).mintBatch(await assuranceContract.getAddress(), [1], [1000]);
    await assuranceContract.connect(seller).setPricesERC1155([1], [ethers.parseEther("0.1")]);
    await erc1155Token.connect(seller).setReceiptTransferBridge(await assuranceContract.getAddress(), true);
  });

  async function delegateAmount(amount, delay) {
    await paymentToken.connect(alice).approve(await notes.getAddress(), amount);
    const noteId = await notes.connect(alice).deposit.staticCall(await paymentToken.getAddress(), 0, 0, amount);
    await notes.connect(alice).deposit(await paymentToken.getAddress(), 0, 0, amount);
    await notes.connect(alice).delegateWithDelay(noteId, bob.address, amount, delay);
    return noteId;
  }

  const marketArgs = (noteId = 1) => [
    noteId,
    assuranceContract.target,
    erc1155Token.target,
    1,
    1,
  ];

  it("spends immediately when the delay is zero and blocks a direct spend when it is not", async function () {
    const immediate = await delegateAmount(ethers.parseEther("0.1"), 0);
    await notes.connect(bob).scheduleSpend(
      immediate,
      assuranceContract.target,
      erc1155Token.target,
      1,
      1
    );
    expect((await notes.notes(immediate)).donor).to.equal(ethers.ZeroAddress);

    const delayed = await delegateAmount(ethers.parseEther("0.1"), 3600);
    const balanceBefore = await paymentToken.balanceOf(await notes.getAddress());
    await expect(
      notes.connect(bob).purchaseFromPrimaryMarket(
        [{ noteId: delayed, shares: 1 }],
        assuranceContract.target,
        erc1155Token.target,
        1,
        1
      )
    ).to.be.revertedWithCustomError(notes, "SpendMustBeScheduled");
    await expect(
      notes.connect(carol).purchaseFromPrimaryMarket(
        [{ noteId: delayed, shares: 1 }],
        assuranceContract.target,
        erc1155Token.target,
        1,
        1
      )
    ).to.be.revertedWithCustomError(notes, "NotController");
    expect(await paymentToken.balanceOf(await notes.getAddress())).to.equal(balanceBefore);
  });

  it("lets only the donor or delegate cancel a scheduled spend, and leaves the balance", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.1"), 3600);
    await notes.connect(bob).scheduleSpend(...marketArgs(noteId));
    const balanceBefore = await paymentToken.balanceOf(await notes.getAddress());
    await expect(notes.connect(carol).cancelScheduledSpend(noteId))
      .to.be.revertedWithCustomError(notes, "NotController");
    expect((await notes.pendingSpends(noteId)).exists).to.equal(true);
    expect(await paymentToken.balanceOf(await notes.getAddress())).to.equal(balanceBefore);
    await notes.connect(alice).cancelScheduledSpend(noteId);
    expect((await notes.pendingSpends(noteId)).exists).to.equal(false);
    expect(await paymentToken.balanceOf(await notes.getAddress())).to.equal(balanceBefore);
  });

  it("lets anyone complete a scheduled spend after the delay, and the donor approve it early", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.2"), 3600);
    await notes.connect(bob).splitNote(noteId, ethers.parseEther("0.1"));
    const splitId = noteId + 1n;
    await notes.connect(bob).scheduleSpend(
      splitId,
      assuranceContract.target,
      erc1155Token.target,
      1,
      1
    );

    await expect(notes.connect(carol).executeScheduledSpend(splitId))
      .to.be.revertedWithCustomError(notes, "SpendNotDue");
    await expect(notes.connect(bob).splitNote(splitId, 1))
      .to.be.revertedWithCustomError(notes, "SpendAlreadyScheduled");

    const { nonce } = await notes.pendingSpends(splitId);
    await notes.connect(alice).approveScheduledSpend(splitId, nonce);
    expect((await notes.pendingSpends(splitId)).exists).to.equal(false);

    await notes.connect(bob).scheduleSpend(
      noteId,
      assuranceContract.target,
      erc1155Token.target,
      1,
      1
    );
    await time.increase(3600);
    await notes.connect(carol).executeScheduledSpend(noteId);
    expect((await notes.pendingSpends(noteId)).exists).to.equal(false);
  });

  it("rejects early approval for a cancelled or replaced schedule", async function () {
    const amount = ethers.parseEther("0.1");
    const noteId = await delegateAmount(amount, 3600);
    await notes.connect(bob).scheduleSpend(...marketArgs(noteId));
    const original = await notes.pendingSpends(noteId);
    await notes.connect(bob).cancelScheduledSpend(noteId);

    await expect(notes.connect(alice).approveScheduledSpend(noteId, original.nonce))
      .to.be.revertedWithCustomError(notes, "NoScheduledSpend");

    await notes.connect(bob).scheduleSpend(...marketArgs(noteId));
    const replacement = await notes.pendingSpends(noteId);
    await expect(notes.connect(alice).approveScheduledSpend(noteId, original.nonce))
      .to.be.revertedWithCustomError(notes, "StaleScheduledSpend");
    expect(await notes.pendingSpends(noteId)).to.deep.equal(replacement);
    expect(await paymentToken.balanceOf(notes.target)).to.equal(amount);

    await expect(notes.connect(alice).approveScheduledSpend(noteId, replacement.nonce))
      .to.emit(notes, "SpendExecuted")
      .withArgs(noteId, replacement.nonce, alice.address, true);
    expect((await notes.pendingSpends(noteId)).exists).to.equal(false);
    expect(await paymentToken.balanceOf(notes.target)).to.equal(0n);
  });

  it("clears a pending spend when the donor revokes", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.1"), 60);
    await notes.connect(bob).scheduleSpend(...marketArgs(noteId));
    const nonce = (await notes.pendingSpends(noteId)).nonce;
    await expect(notes.connect(alice).revoke(noteId))
      .to.emit(notes, "SpendScheduleCleared")
      .withArgs(noteId, nonce);
    expect((await notes.pendingSpends(noteId)).exists).to.equal(false);
  });

  it("clears a pending spend when the donor replaces the delegate", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.1"), 60);
    await notes.connect(bob).scheduleSpend(...marketArgs(noteId));
    await notes.connect(alice).replaceDelegate(noteId, carol.address, 60);
    expect((await notes.pendingSpends(noteId)).exists).to.equal(false);
  });

  it("rejects a schedule whose price is not the whole note", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.2"), 3600);
    await expect(
      notes.connect(bob).scheduleSpend(...marketArgs(noteId))
    ).to.be.revertedWithCustomError(notes, "ScheduledSpendMustUseWholeNote");
  });

  it("keeps an in-flight deadline when she changes the delay", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.1"), 1000);
    await notes.connect(bob).scheduleSpend(...marketArgs(noteId));
    const deadline = (await notes.pendingSpends(noteId)).deadline;
    await notes.connect(alice).setSpendDelay(noteId, 10);
    expect((await notes.pendingSpends(noteId)).deadline).to.equal(deadline);
    expect(await notes.spendPolicies(noteId)).to.equal(10);
    expect(await notes.effectivePendingSpendDeadline(noteId)).to.equal(deadline);
    await time.increase(20);
    await expect(notes.connect(bob).executeScheduledSpend(noteId))
      .to.be.revertedWithCustomError(notes, "SpendNotDue");
    await time.increaseTo(deadline);
    await notes.connect(bob).executeScheduledSpend(noteId);
    expect((await notes.pendingSpends(noteId)).exists).to.equal(false);
  });

  it("does not apply the delay when the donor spends the note herself", async function () {
    const noteId = await delegateAmount(ethers.parseEther("0.1"), 3600);
    await notes.connect(alice).revoke(noteId);
    await notes.connect(alice).purchaseFromPrimaryMarket(
      [{ noteId, shares: 1 }],
      assuranceContract.target,
      erc1155Token.target,
      1,
      1
    );
    expect((await notes.notes(noteId)).donor).to.equal(ethers.ZeroAddress);
  });
});
