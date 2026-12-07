import { expect } from "chai";
import hre from "hardhat";
const { ethers } = hre;

describe("DelegatableNotes - Core Functionality", function () {
  let notes;
  let alice, bob, charlie;

  beforeEach(async function () {
    [alice, bob, charlie] = await ethers.getSigners();

    const AssuranceContractFactory = await ethers.getContractFactory("AssuranceContractFactory");
    const assuranceFactory = await AssuranceContractFactory.deploy();

    const DelegatableNotes = await ethers.getContractFactory("DelegatableNotes");
    notes = await DelegatableNotes.deploy(
      await assuranceFactory.getAddress()
    );
  });

  describe("ETH Deposits and Withdrawals", function () {
    it("Should allow depositing ETH", async function () {
      const amount = ethers.parseEther("1.0");

      await expect(notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount }))
        .to.emit(notes, "NoteCreated")
        .withArgs(1, alice.address, ethers.ZeroAddress, amount, ethers.ZeroAddress, 0, 0);

      const note = await notes.notes(1);
      expect(note.amount).to.equal(amount);
      expect(note.token).to.equal(ethers.ZeroAddress);
    });

    it("Should allow reclaiming ETH from undelegated root note", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      const balanceBefore = await ethers.provider.getBalance(alice.address);
      const tx = await notes.connect(alice).reclaimFunds(1);
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * receipt.gasPrice;
      const balanceAfter = await ethers.provider.getBalance(alice.address);

      expect(balanceAfter - balanceBefore + gasCost).to.equal(amount);
    });

    it("Should not allow reclaiming delegated note", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });
      await notes.connect(alice).delegate(1, bob.address, amount);

      // Alice must revoke before withdrawing; bob can never withdraw.
      await expect(notes.connect(alice).reclaimFunds(1)).to.be.revertedWithCustomError(notes, "NoteIsDelegated");
      await expect(notes.connect(bob).reclaimFunds(1)).to.be.revertedWithCustomError(notes, "NotDonor");
    });
  });

  describe("Full Delegation", function () {
    it("Should allow delegating full amount", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      await expect(notes.connect(alice).delegate(1, bob.address, amount))
        .to.emit(notes, "NoteDelegated");

      const note1 = await notes.notes(1);
      expect(note1.amount).to.equal(amount);
      expect(note1.donor).to.equal(alice.address);
      expect(note1.delegate).to.equal(bob.address);
      expect(await notes.controllerOf(1)).to.equal(bob.address);
    });

    it("Should reject a second delegation hop", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });
      await notes.connect(alice).delegate(1, bob.address, amount);

      await expect(
        notes.connect(bob).delegate(1, charlie.address, amount)
      ).to.be.revertedWithCustomError(notes, "NotDonor");
      await expect(
        notes.connect(alice).delegate(1, charlie.address, amount)
      ).to.be.revertedWithCustomError(notes, "NoteIsDelegated");
    });

    it("Should replace a delegate on the same note", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });
      await notes.connect(alice).delegate(1, bob.address, amount);

      await expect(notes.connect(alice).replaceDelegate(1, charlie.address, 0))
        .to.emit(notes, "NoteDelegated")
        .withArgs(1, charlie.address);

      const replaced = await notes.notes(1);
      expect(replaced.amount).to.equal(amount);
      expect(replaced.donor).to.equal(alice.address);
      expect(replaced.delegate).to.equal(charlie.address);

      await notes.connect(alice).revoke(1);
      await expect(notes.connect(alice).reclaimFunds(1)).to.emit(notes, "FundsReclaimed");
    });

    it("Should reject replacement by the delegate and on an undelegated note", async function () {
      const amount = ethers.parseEther("1");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      await expect(
        notes.connect(alice).replaceDelegate(1, bob.address, 0)
      ).to.be.revertedWithCustomError(notes, "NoteNotDelegated");

      await notes.connect(alice).delegate(1, bob.address, amount);
      await expect(
        notes.connect(bob).replaceDelegate(1, charlie.address, 0)
      ).to.be.revertedWithCustomError(notes, "NotDonor");
      await expect(
        notes.connect(alice).replaceDelegate(1, bob.address, 0)
      ).to.be.revertedWithCustomError(notes, "CircularDelegationDetected");
    });

    it("Should not allow delegating to zero address", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      await expect(
        notes.connect(alice).delegate(1, ethers.ZeroAddress, amount)
      ).to.be.revertedWithCustomError(notes, "CannotDelegateToZeroAddress");
    });

    it("Should not allow non-owner to delegate", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      await expect(
        notes.connect(bob).delegate(1, charlie.address, amount)
      ).to.be.revertedWithCustomError(notes, "NotDonor");
    });
  });

  describe("Partial Delegation (Splitting cash)", function () {
    it("Should split chain when delegating partial amount", async function () {
      const amount = ethers.parseEther("10.0");
      const delegateAmount = ethers.parseEther("3.0");

      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      const delegatedId = await notes.connect(alice).delegate.staticCall(1, bob.address, delegateAmount);
      expect(delegatedId).to.equal(2);

      await notes.connect(alice).delegate(1, bob.address, delegateAmount);

      const delegatedNote = await notes.notes(delegatedId);
      expect(delegatedNote.amount).to.equal(delegateAmount);
      expect(delegatedNote.delegate).to.equal(bob.address);

      const remainderNote = await notes.notes(1);
      expect(remainderNote.amount).to.equal(amount - delegateAmount);
      expect(remainderNote.delegate).to.equal(ethers.ZeroAddress);
    });

    it("Should emit NoteSplit and NoteCreated events", async function () {
      const amount = ethers.parseEther("10.0");
      const delegateAmount = ethers.parseEther("3.0");

      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      await expect(notes.connect(alice).delegate(1, bob.address, delegateAmount))
        .to.emit(notes, "NoteSplit").withArgs(1, 2, delegateAmount)
        .and.to.emit(notes, "NoteCreated").withArgs(2, alice.address, bob.address, delegateAmount, ethers.ZeroAddress, 0, 0);
    });
  });

  describe("Circular Delegation Prevention", function () {
    it("Should prevent direct circular delegation", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      await expect(
        notes.connect(alice).delegate(1, alice.address, amount)
      ).to.be.revertedWithCustomError(notes, "CircularDelegationDetected");
    });
  });

  describe("Revocation", function () {
    it("Should allow revoking simple delegation", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });
      await notes.connect(alice).delegate(1, bob.address, amount);

      await expect(notes.connect(alice).revoke(1))
        .to.emit(notes, "NoteRevoked").withArgs(1, alice.address);
      expect((await notes.notes(1)).delegate).to.equal(ethers.ZeroAddress);
    });

    it("Should let the delegate hand a note back, and nobody else", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });
      await notes.connect(alice).delegate(1, bob.address, amount);
      await expect(notes.connect(charlie).revoke(1)).to.be.revertedWithCustomError(notes, "NotController");
      await expect(notes.connect(bob).revoke(1)).to.emit(notes, "NoteRevoked").withArgs(1, bob.address);
      await expect(notes.connect(bob).revoke(1)).to.be.revertedWithCustomError(notes, "NoteNotDelegated");
    });
  });


  describe("Edge Cases", function () {
    it("Should handle minimum ETH amount (1 wei)", async function () {
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: 1 });
      const note = await notes.notes(1);
      expect(note.amount).to.equal(1);
    });

    it("Should handle large ETH amounts", async function () {
      const largeAmount = ethers.parseEther("1000");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: largeAmount });
      const note = await notes.notes(1);
      expect(note.amount).to.equal(largeAmount);
    });

    it("Should increment note IDs correctly", async function () {
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: ethers.parseEther("1") });
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: ethers.parseEther("1") });
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: ethers.parseEther("1") });

      expect((await notes.notes(1)).amount).to.equal(ethers.parseEther("1"));
      expect((await notes.notes(2)).amount).to.equal(ethers.parseEther("1"));
      expect((await notes.notes(3)).amount).to.equal(ethers.parseEther("1"));
    });

    it("Should allow delegating exact amount (no remainder)", async function () {
      const amount = ethers.parseEther("1.0");
      await notes.connect(alice).deposit(ethers.ZeroAddress, 0, 0, 0, { value: amount });

      expect(await notes.connect(alice).delegate.staticCall(1, bob.address, amount)).to.equal(1);
    });
  });
});
