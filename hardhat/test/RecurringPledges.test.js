import { expect } from "chai";
import hre from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs.js";

const { ethers } = hre;

async function deployFixture() {
  const [alice, bob, carol] = await ethers.getSigners();

  const AssuranceContractFactory = await ethers.getContractFactory("AssuranceContractFactory");
  const assuranceFactory = await AssuranceContractFactory.deploy();

  const DelegatableNotes = await ethers.getContractFactory("DelegatableNotes");
  const notes = await DelegatableNotes.deploy(
    await assuranceFactory.getAddress()
  );

  const RecurringPledges = await ethers.getContractFactory("RecurringPledges");
  const recurringPledges = await RecurringPledges.deploy(await notes.getAddress());
  await notes.setRecurringPledgeRegistry(await recurringPledges.getAddress());

  const FreeERC20 = await ethers.getContractFactory("FreeERC20");
  const token = await FreeERC20.deploy("Test USD", "USDZZZ", 6);
  await token.mintTo(alice.address, 1_000_000n);

  return { alice, bob, carol, notes, recurringPledges, token };
}

describe("RecurringPledges", function () {
  it("copies the pledge delay onto the first note", async function () {
    const { alice, bob, notes, recurringPledges, token } = await deployFixture();
    await token.connect(alice).approve(notes.target, 10_000n);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address, token.target, 10_000n, 60, "bafy-cause", 100
    );
    expect(await notes.spendPolicies(1)).to.equal(100);
    expect((await recurringPledges.pledges(1)).spendDelay).to.equal(100);
  });

  it("copies policy edits only to later notes and enforces the owner", async function () {
    const { alice, bob, notes, recurringPledges, token } = await deployFixture();
    await token.connect(alice).approve(notes.target, 30_000n);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address, token.target, 10_000n, 60, "bafy-cause", 100
    );
    await expect(recurringPledges.connect(bob).updateSpendPolicy(1, 40))
      .to.be.revertedWithCustomError(recurringPledges, "NotPledgeOwner");
    await recurringPledges.updateSpendPolicy(1, 40);
    await time.increase(60);
    await recurringPledges.executeDue(1);
    expect(await notes.spendPolicies(1)).to.equal(100);
    expect(await notes.spendPolicies(2)).to.equal(40);
    await recurringPledges.updateSpendPolicy(1, 10);
    expect((await recurringPledges.pledges(1)).spendDelay).to.equal(10);
    await time.increase(60);
    await recurringPledges.executeDue(1);
    expect(await notes.spendPolicies(3)).to.equal(10);
    expect(await notes.spendPolicies(2)).to.equal(40);
    await recurringPledges.cancelStandingPledge(1);
    await expect(recurringPledges.updateSpendPolicy(1, 5))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeInactive");
  });

  it("creates a public pledge intent and executes the first note immediately", async function () {
    const { alice, bob, notes, recurringPledges, token } = await deployFixture();
    const amount = 10_000n;
    const period = 30n * 24n * 60n * 60n;

    await token.connect(alice).approve(await notes.getAddress(), amount * 12n);

    const tx = recurringPledges.connect(alice).createStandingPledge(
      bob.address,
      await token.getAddress(),
      amount,
      period,
      "bafy-cause",
      0
    );

    await expect(tx)
      .to.emit(recurringPledges, "StandingPledgeCreated")
      .withArgs(1, alice.address, bob.address, await token.getAddress(), amount, period, "bafy-cause", 0, 0)
      .and.to.emit(notes, "NoteCreated")
      .withArgs(1, alice.address, bob.address, amount, await token.getAddress(), 0, 0)
      .and.to.emit(recurringPledges, "StandingPledgeExecuted")
      .withArgs(1, 1, anyValue);

    const pledge = await recurringPledges.pledges(1);
    expect(pledge.rootOwner).to.equal(alice.address);
    expect(pledge.delegateTo).to.equal(bob.address);
    expect(pledge.amountPerPeriod).to.equal(amount);
    expect(pledge.active).to.equal(true);
    expect(pledge.lastExecuted).to.be.greaterThan(0);

    const note = await notes.notes(1);
    expect(note.amount).to.equal(amount);
    expect(note.token).to.equal(await token.getAddress());
    expect(await token.balanceOf(await notes.getAddress())).to.equal(amount);
  });

  it("allows anyone to execute a due pledge but not before it is due", async function () {
    const { alice, bob, carol, notes, recurringPledges, token } = await deployFixture();
    const amount = 10_000n;
    const period = 60n;

    await token.connect(alice).approve(await notes.getAddress(), amount * 3n);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address,
      await token.getAddress(),
      amount,
      period,
      "bafy-cause",
      0
    );

    await expect(recurringPledges.connect(carol).executeDue(1))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeNotDue");

    await time.increase(Number(period));

    await expect(recurringPledges.connect(carol).executeDue(1))
      .to.emit(notes, "NoteCreated")
      .withArgs(2, alice.address, bob.address, amount, await token.getAddress(), 0, 0)
      .and.to.emit(recurringPledges, "StandingPledgeExecuted");

    expect(await token.balanceOf(await notes.getAddress())).to.equal(amount * 2n);
  });

  it("lets the pledger cancel future executions", async function () {
    const { alice, bob, carol, recurringPledges, token, notes } = await deployFixture();
    const amount = 10_000n;

    await token.connect(alice).approve(await notes.getAddress(), amount * 2n);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address,
      await token.getAddress(),
      amount,
      60,
      "bafy-cause",
      0
    );

    await expect(recurringPledges.connect(carol).cancelStandingPledge(1))
      .to.be.revertedWithCustomError(recurringPledges, "NotPledgeOwner");

    await expect(recurringPledges.connect(alice).cancelStandingPledge(1))
      .to.emit(recurringPledges, "StandingPledgeCancelled")
      .withArgs(1, alice.address);

    await time.increase(60);
    await expect(recurringPledges.executeDue(1))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeInactive");
  });

  it("does not let arbitrary callers use the contract helper", async function () {
    const { alice, bob, notes, token } = await deployFixture();

    await expect(notes.connect(alice).createDelegatedNoteFor(
      alice.address,
      await token.getAddress(),
      10_000n,
      bob.address,
      0
    )).to.be.revertedWithCustomError(notes, "UnauthorizedRecurringPledgeRegistry");
  });

  it("freezes the recurring pledge registry after the initial set", async function () {
    const { carol, notes, recurringPledges } = await deployFixture();

    await expect(notes.setRecurringPledgeRegistry(carol.address))
      .to.be.revertedWithCustomError(notes, "RecurringPledgeRegistryAlreadySet");

    expect(await notes.recurringPledgeRegistry()).to.equal(await recurringPledges.getAddress());
  });

  it("rejects self-delegation and empty creation inputs", async function () {
    const { alice, bob, recurringPledges, token } = await deployFixture();
    const amount = 10_000n;
    const tokenAddress = await token.getAddress();

    await expect(recurringPledges.connect(alice).createStandingPledge(
      alice.address, tokenAddress, amount, 60, "bafy-cause", 0,
    )).to.be.revertedWithCustomError(recurringPledges, "SelfDelegationNotAllowed");

    await expect(recurringPledges.connect(alice).createStandingPledge(
      ethers.ZeroAddress, tokenAddress, amount, 60, "bafy-cause", 0,
    )).to.be.revertedWithCustomError(recurringPledges, "ZeroAddress");

    await expect(recurringPledges.connect(alice).createStandingPledge(
      bob.address, ethers.ZeroAddress, amount, 60, "bafy-cause", 0,
    )).to.be.revertedWithCustomError(recurringPledges, "ZeroAddress");

    await expect(recurringPledges.connect(alice).createStandingPledge(
      bob.address, tokenAddress, 0, 60, "bafy-cause", 0,
    )).to.be.revertedWithCustomError(recurringPledges, "AmountMustBeGreaterThanZero");

    await expect(recurringPledges.connect(alice).createStandingPledge(
      bob.address, tokenAddress, amount, 0, "bafy-cause", 0,
    )).to.be.revertedWithCustomError(recurringPledges, "PeriodMustBeGreaterThanZero");

    expect(await recurringPledges.nextPledgeId()).to.equal(1n);
  });

  it("rejects cancel, policy edits, and execution of a missing pledge", async function () {
    const { alice, recurringPledges } = await deployFixture();

    await expect(recurringPledges.connect(alice).cancelStandingPledge(1))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeDoesNotExist");
    await expect(recurringPledges.connect(alice).updateSpendPolicy(1, 10))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeDoesNotExist");
    await expect(recurringPledges.executeDue(1))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeDoesNotExist");
    expect(await recurringPledges.isDue(1)).to.equal(false);
    expect(await recurringPledges.isFundable(1)).to.equal(false);
  });

  it("reports due and fundable only when a stranger could actually pull", async function () {
    const { alice, bob, notes, recurringPledges, token } = await deployFixture();
    const amount = 10_000n;
    const period = 60n;
    await token.connect(alice).approve(await notes.getAddress(), amount);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address, await token.getAddress(), amount, period, "bafy-cause", 0,
    );

    expect(await recurringPledges.isDue(1)).to.equal(false);
    expect(await recurringPledges.isFundable(1)).to.equal(false);

    await token.mintTo(alice.address, amount);
    await token.connect(alice).approve(await notes.getAddress(), amount);
    expect(await recurringPledges.isFundable(1)).to.equal(true);

    const pledge = await recurringPledges.pledges(1);
    await time.setNextBlockTimestamp(pledge.lastExecuted + period - 1n);
    await expect(recurringPledges.executeDue(1))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeNotDue");
    expect(await recurringPledges.isDue(1)).to.equal(false);

    await time.setNextBlockTimestamp(pledge.lastExecuted + period);
    await ethers.provider.send("evm_mine", []);
    expect(await recurringPledges.isDue(1)).to.equal(true);
    await recurringPledges.executeDue(1);
    expect(await recurringPledges.isDue(1)).to.equal(false);
    expect(await token.balanceOf(await notes.getAddress())).to.equal(amount * 2n);
  });

  it("does not advance a pledge when the token pull fails", async function () {
    const { alice, bob, carol, notes, recurringPledges, token } = await deployFixture();
    const amount = 10_000n;
    const period = 60n;
    await token.connect(alice).approve(await notes.getAddress(), amount);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address, await token.getAddress(), amount, period, "bafy-cause", 0,
    );
    const before = await recurringPledges.pledges(1);
    await token.connect(alice).approve(await notes.getAddress(), 0);
    await time.increase(Number(period));

    await expect(recurringPledges.connect(carol).executeDue(1)).to.be.reverted;

    const after = await recurringPledges.pledges(1);
    expect(after.lastExecuted).to.equal(before.lastExecuted);
    expect(after.active).to.equal(true);
    expect(await recurringPledges.nextPledgeId()).to.equal(2n);
    expect(await token.balanceOf(await notes.getAddress())).to.equal(amount);
    expect(await token.balanceOf(alice.address)).to.equal(1_000_000n - amount);
  });

  it("rejects a second cancel and keeps the cancelled pledge unfundable", async function () {
    const { alice, bob, notes, recurringPledges, token } = await deployFixture();
    await token.connect(alice).approve(await notes.getAddress(), 20_000n);
    await recurringPledges.connect(alice).createStandingPledge(
      bob.address, await token.getAddress(), 10_000n, 60, "bafy-cause", 0,
    );
    await recurringPledges.connect(alice).cancelStandingPledge(1);

    await expect(recurringPledges.connect(alice).cancelStandingPledge(1))
      .to.be.revertedWithCustomError(recurringPledges, "PledgeInactive");
    expect(await recurringPledges.isDue(1)).to.equal(false);
    expect(await recurringPledges.isFundable(1)).to.equal(false);
  });

  it("keeps a minted note's delay from creation and ignores a later policy edit", async function () {
    const { alice, bob, notes, recurringPledges, token } = await deployFixture();
    await token.connect(alice).approve(notes.target, 30_000n);
    const created = await recurringPledges.connect(alice).createStandingPledge(
      bob.address, token.target, 10_000n, 60, "bafy-cause", 100,
    );
    const createdReceipt = await created.wait();
    const createdAt = (await ethers.provider.getBlock(createdReceipt.blockNumber)).timestamp;

    await recurringPledges.connect(alice).updateSpendPolicy(1, 999);
    expect(await notes.spendPolicies(1)).to.equal(100);
    expect((await recurringPledges.pledges(1)).spendDelay).to.equal(999);

    await time.increase(60);
    const second = await recurringPledges.executeDue(1);
    const secondReceipt = await second.wait();
    const secondAt = (await ethers.provider.getBlock(secondReceipt.blockNumber)).timestamp;
    expect(await notes.spendPolicies(1)).to.equal(100);
    expect(await notes.spendPolicies(2)).to.equal(999);
    expect(secondAt).to.be.greaterThan(createdAt);

    await recurringPledges.connect(alice).updateSpendPolicy(1, 1);
    expect(await notes.spendPolicies(1)).to.equal(100);
    expect(await notes.spendPolicies(2)).to.equal(999);
  });
});
