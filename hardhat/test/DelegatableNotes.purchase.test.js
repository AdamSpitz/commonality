import { expect } from "chai";
import hre from "hardhat";
const { ethers } = hre;

describe("DelegatableNotes - Purchase Functionality", function () {
  let notes;
  let alice, bob, seller;
  let erc1155Token;
  let paymentToken;
  let assuranceContract;
  let assuranceFactory;

  beforeEach(async function () {
    [alice, bob, seller] = await ethers.getSigners();

    const PremintingERC20 = await ethers.getContractFactory("PremintingERC20");
    paymentToken = await PremintingERC20.deploy(
      seller.address,
      "Delegation Payment Token",
      "DPT",
      "https://example.com/payment-token.json"
    );
    await paymentToken.connect(seller).mint(alice.address, ethers.parseEther("1000"));
    await paymentToken.connect(seller).mint(bob.address, ethers.parseEther("1000"));
    await paymentToken.connect(seller).mint(seller.address, ethers.parseEther("1000"));

    const AssuranceContractFactory = await ethers.getContractFactory("AssuranceContractFactory");
    assuranceFactory = await AssuranceContractFactory.deploy();

    const DelegatableNotes = await ethers.getContractFactory("DelegatableNotes");
    notes = await DelegatableNotes.deploy(
      await assuranceFactory.getAddress()
    );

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
      ethers.parseEther("0.3"),
      deadline
    );
    await assuranceContract.connect(seller).setCondition(await condition.getAddress());

    await erc1155Token.connect(seller).mintBatch(
      await assuranceContract.getAddress(),
      [1, 2, 3],
      [1000, 1000, 1000]
    );

    await assuranceContract.connect(seller).setPricesERC1155(
      [1, 2, 3],
      [ethers.parseEther("0.1"), ethers.parseEther("0.2"), ethers.parseEther("0.5")]
    );
    await erc1155Token.connect(seller).setReceiptTransferBridge(await assuranceContract.getAddress(), true);
  });

  async function depositPaymentNote(signer, amount) {
    await paymentToken.connect(signer).approve(await notes.getAddress(), amount);
    return notes.connect(signer).deposit(await paymentToken.getAddress(), 0, 0, amount);
  }

  function purchaseShare(noteId, shares) {
    return { noteId, shares };
  }

  describe("primary-market purchases", function () {
    it("redeems each receipt separately, paying unreimbursed principal plus uncollected reimbursement", async function () {
      const contribution = ethers.parseEther('0.3');
      await depositPaymentNote(alice, ethers.parseEther('0.2'));
      await depositPaymentNote(alice, ethers.parseEther('0.1'));
      await notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 2), purchaseShare(2, 1)], assuranceContract.target, erc1155Token.target, 1, 3);
      // Receipts 3 (0.2) and 4 (0.1). Hand the small one to bob.
      await notes.connect(alice).delegate(4, bob.address, 1);
      await paymentToken.connect(seller).approve(assuranceContract.target, contribution);
      await assuranceContract.connect(seller).reimburse(seller.address, ethers.parseEther('0.15'), true);
      await notes.connect(alice).claimReimbursementIntoNote(3, assuranceContract.target); // note 5: 0.1
      await assuranceContract.connect(seller).refuse();

      await expect(notes.connect(bob).redeemPoolIntoNote(4, assuranceContract.target))
        .to.emit(notes, 'PoolPrincipalRedeemedIntoNote')
        .withArgs(bob.address, assuranceContract.target, 4, ethers.parseEther('0.1'), 6);
      await notes.connect(alice).redeemPoolIntoNote(3, assuranceContract.target); // note 7: 0.1
      expect((await notes.notes(5)).amount).to.equal(ethers.parseEther('0.1'));
      const bobCash = await notes.notes(6);
      expect(bobCash.amount).to.equal(ethers.parseEther('0.1'));
      expect(bobCash.delegate).to.equal(bob.address);
      expect((await notes.notes(7)).amount).to.equal(ethers.parseEther('0.1'));
      expect((await notes.notes(3)).donor).to.equal(ethers.ZeroAddress);
      await expect(notes.connect(bob).redeemPoolIntoNote(4, assuranceContract.target))
        .to.be.revertedWithCustomError(notes, 'NoteDoesNotExist');
      expect(await paymentToken.balanceOf(notes.target)).to.equal(contribution);
    });

    it("never lets per-receipt rounding pay out more than the market credited", async function () {
      await assuranceContract.connect(seller).setPricesERC1155([4], [1]);
      await erc1155Token.connect(seller).mintBatch(assuranceContract.target, [4], [5]);
      await depositPaymentNote(alice, 2n);
      await depositPaymentNote(alice, 3n);
      await notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 2), purchaseShare(2, 3)], assuranceContract.target, erc1155Token.target, 4, 5);
      // Receipts 3 (2 shares) and 4 (3 shares).
      await paymentToken.connect(seller).approve(assuranceContract.target, ethers.parseEther('1'));
      // A plain donation reaches the threshold; it earns no reimbursement.
      await assuranceContract.connect(seller).donateNormallyERC1155(seller.address, erc1155Token.target, [1], [3], '0x');
      await assuranceContract.connect(seller).reimburse(seller.address, 2, true);
      expect(await notes.claimableReimbursement(3)).to.equal(0); // floor(2*2/5)
      expect(await notes.claimableReimbursement(4)).to.equal(1); // floor(3*2/5)
      await notes.connect(alice).claimReimbursementIntoNote(4, assuranceContract.target);
      await expect(notes.connect(alice).claimReimbursementIntoNote(3, assuranceContract.target))
        .to.be.revertedWithCustomError(notes, 'NoReimbursementAvailable');
      await assuranceContract.connect(seller).reimburse(seller.address, 1, true);
      expect(await notes.claimableReimbursement(3)).to.equal(1); // floor(2*3/5)
      expect(await notes.claimableReimbursement(4)).to.equal(0); // floor(3*3/5) - 1
      await assuranceContract.connect(seller).reimburse(seller.address, 2, true);
      await notes.connect(alice).claimReimbursementIntoNote(3, assuranceContract.target);
      await notes.connect(alice).claimReimbursementIntoNote(4, assuranceContract.target);
      expect((await notes.reimbursementClaims(3)).withdrawn).to.equal(2);
      expect((await notes.reimbursementClaims(4)).withdrawn).to.equal(3);
      expect(await assuranceContract.withdrawableReimbursements(notes.target)).to.equal(0);
    });

    it("purchases one token type using a single exact note", async function () {
      const paymentAmount = ethers.parseEther("0.3");
      await depositPaymentNote(alice, paymentAmount);

      await notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 3)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      );

      const originalNote = await notes.notes(1);
      expect(originalNote.amount).to.equal(0);

      const outputNote = await notes.notes(2);
      expect(outputNote.token).to.equal(await erc1155Token.getAddress());
      expect(outputNote.tokenType).to.equal(1);
      expect(outputNote.tokenId).to.equal(1);
      expect(outputNote.amount).to.equal(3);
    });

    it("leaves payment-note remainder when only part of a note is spent", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const paymentAmount = ethers.parseEther("0.3");
      await depositPaymentNote(alice, depositAmount);

      await expect(notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 3)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      )).to.emit(notes, "NoteConsumed").withArgs(1, paymentAmount, depositAmount - paymentAmount, false);

      const note = await notes.notes(1);
      expect(note.amount).to.equal(depositAmount - paymentAmount);
      expect(note.token).to.equal(await paymentToken.getAddress());
    });

    it("uses explicit shares to avoid arbitrary output rounding", async function () {
      const amount1 = ethers.parseEther("0.3");
      const amount2 = ethers.parseEther("0.3");
      await depositPaymentNote(alice, amount1);
      await depositPaymentNote(alice, amount2);

      const tx = notes.connect(alice).purchaseFromPrimaryMarket(
        [
          purchaseShare(1, 3),
          purchaseShare(2, 3)
        ],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        6
      );

      await expect(tx).to.emit(notes, "NoteCreated").withArgs(3, alice.address, ethers.ZeroAddress, 3, await erc1155Token.getAddress(), 1, 1);
      await expect(tx).to.emit(notes, "NoteCreated").withArgs(4, alice.address, ethers.ZeroAddress, 3, await erc1155Token.getAddress(), 1, 1);
    });

    it("supports unequal explicit shares", async function () {
      await depositPaymentNote(alice, ethers.parseEther("0.2"));
      await depositPaymentNote(alice, ethers.parseEther("0.1"));

      await notes.connect(alice).purchaseFromPrimaryMarket(
        [
          purchaseShare(1, 2),
          purchaseShare(2, 1)
        ],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      );

      expect((await notes.notes(3)).amount).to.equal(2);
      expect((await notes.notes(4)).amount).to.equal(1);
    });

    it("rejects shares whose sum does not equal the purchased count", async function () {
      await depositPaymentNote(alice, ethers.parseEther("0.3"));

      await expect(notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 2)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      )).to.be.revertedWithCustomError(notes, "InvalidPurchaseShares");
    });

    it("rejects zero shares", async function () {
      await depositPaymentNote(alice, ethers.parseEther("0.3"));

      await expect(notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 0)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      )).to.be.revertedWithCustomError(notes, "InvalidPurchaseShares");
    });

    it("rejects a caller who does not control the note", async function () {
      await depositPaymentNote(alice, ethers.parseEther("0.3"));

      await expect(notes.connect(bob).purchaseFromPrimaryMarket(
        [purchaseShare(1, 3)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      )).to.be.revertedWithCustomError(notes, "NotController");

      await notes.connect(alice).delegate(1, bob.address, ethers.parseEther("0.3"));
      await expect(notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 3)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      )).to.be.revertedWithCustomError(notes, "NotController");
    });

    it("gives the receipt the paying note's donor and delegate", async function () {
      const paymentAmount = ethers.parseEther("0.3");
      await depositPaymentNote(alice, paymentAmount);
      await notes.connect(alice).delegate(1, bob.address, paymentAmount);

      await notes.connect(bob).purchaseFromPrimaryMarket(
        [purchaseShare(1, 3)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      );

      const receipt = await notes.notes(2);
      expect(receipt.donor).to.equal(alice.address);
      expect(receipt.delegate).to.equal(bob.address);
    });

    it("returns capped pro-rata reimbursement to each contributing receipt", async function () {
      const aliceContribution = ethers.parseEther("0.2");
      const sellerContribution = ethers.parseEther("0.1");
      await depositPaymentNote(alice, aliceContribution);
      await depositPaymentNote(seller, sellerContribution);
      await notes.connect(alice).delegate(1, bob.address, aliceContribution);
      await notes.connect(seller).delegate(2, bob.address, sellerContribution);

      await notes.connect(bob).purchaseFromPrimaryMarket(
        [
          purchaseShare(1, 2),
          purchaseShare(2, 1)
        ],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      );

      expect((await notes.reimbursementClaims(3)).contribution).to.equal(aliceContribution);
      expect((await notes.reimbursementClaims(4)).contribution).to.equal(sellerContribution);
      expect(await assuranceContract.scoutShares(await notes.getAddress())).to.equal(
        aliceContribution + sellerContribution
      );

      const firstDonation = ethers.parseEther("0.15");
      await paymentToken.connect(seller).approve(await assuranceContract.getAddress(), aliceContribution + sellerContribution);
      await assuranceContract.connect(seller).reimburse(seller.address, firstDonation, true);

      await expect(notes.connect(bob).claimReimbursementIntoNote(
        3, await assuranceContract.getAddress()
      )).to.emit(notes, "ReimbursementClaimedIntoNote")
        .withArgs(bob.address, await assuranceContract.getAddress(), 3, ethers.parseEther("0.1"), 5);
      await notes.connect(bob).claimReimbursementIntoNote(
        4, await assuranceContract.getAddress()
      );

      expect((await notes.notes(5)).amount).to.equal(ethers.parseEther("0.1"));
      expect((await notes.notes(6)).amount).to.equal(ethers.parseEther("0.05"));

      await assuranceContract.connect(seller).reimburse(seller.address, firstDonation, true);
      await notes.connect(bob).claimReimbursementIntoNote(
        3, await assuranceContract.getAddress()
      );
      await notes.connect(bob).claimReimbursementIntoNote(
        4, await assuranceContract.getAddress()
      );

      expect((await notes.reimbursementClaims(3)).withdrawn).to.equal(aliceContribution);
      expect((await notes.reimbursementClaims(4)).withdrawn).to.equal(sellerContribution);
      await expect(notes.connect(bob).claimReimbursementIntoNote(
        3, await assuranceContract.getAddress()
      )).to.be.revertedWithCustomError(notes, "NoReimbursementAvailable");
    });

    it("keeps one reimbursement record when a whole receipt changes hands", async function () {
      const contribution = ethers.parseEther("0.3");
      await depositPaymentNote(alice, contribution);
      await notes.connect(alice).purchaseFromPrimaryMarket(
        [purchaseShare(1, 3)],
        await assuranceContract.getAddress(),
        await erc1155Token.getAddress(),
        1,
        3
      );
      await paymentToken.connect(seller).approve(await assuranceContract.getAddress(), contribution);
      await assuranceContract.connect(seller).reimburse(seller.address, ethers.parseEther("0.1"), true);
      await notes.connect(alice).claimReimbursementIntoNote(2, await assuranceContract.getAddress());

      await notes.connect(alice).delegate(2, bob.address, 3);
      await assuranceContract.connect(seller).reimburse(seller.address, ethers.parseEther("0.2"), true);
      await notes.connect(bob).claimReimbursementIntoNote(2, await assuranceContract.getAddress());

      expect((await notes.notes(3)).amount).to.equal(ethers.parseEther("0.1"));
      const bobCash = await notes.notes(4);
      expect(bobCash.amount).to.equal(ethers.parseEther("0.2"));
      expect(bobCash.delegate).to.equal(bob.address);
      expect((await notes.reimbursementClaims(2)).withdrawn).to.equal(contribution);
    });
  });

});
