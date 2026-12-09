import { expect } from "chai";
import hre from "hardhat";
const { ethers } = hre;

describe("DelegatableNotes receipt settlement", function () {
  let notes, alice, seller, payment, other, receipt, probe;

  beforeEach(async function () {
    [alice, seller] = await ethers.getSigners();
    const PremintingERC20 = await ethers.getContractFactory("PremintingERC20");
    payment = await PremintingERC20.deploy(seller.address, "Pay", "PAY", "https://example.com/pay.json");
    other = await PremintingERC20.deploy(seller.address, "Other", "OTH", "https://example.com/other.json");
    await payment.connect(seller).mint(alice.address, 100);
    await payment.connect(seller).mint(seller.address, 100);
    await other.connect(seller).mint(seller.address, 100);

    const Probe = await ethers.getContractFactory("ReceiptCustodyProbe");
    probe = await Probe.deploy();
    await probe.setPaymentToken(await payment.getAddress());
    await probe.setOtherToken(await other.getAddress());

    const Factory = await ethers.getContractFactory("MockRegistryMarketFactory");
    const factory = await Factory.deploy(seller.address, await probe.getAddress());
    const Notes = await ethers.getContractFactory("DelegatableNotes");
    notes = await Notes.deploy(await factory.getAddress());

    const PremintingERC1155 = await ethers.getContractFactory("PremintingERC1155");
    receipt = await PremintingERC1155.deploy(seller.address, "https://example.com/{id}.json", "https://example.com/c.json");
    await receipt.connect(seller).mintBatch(await probe.getAddress(), [1], [10]);
    await receipt.connect(seller).setReceiptTransferBridge(await probe.getAddress(), true);

    await payment.connect(alice).approve(await notes.getAddress(), 10);
    await notes.connect(alice).deposit(await payment.getAddress(), 0, 0, 4);
    await payment.connect(seller).transfer(await probe.getAddress(), 10);
    await other.connect(seller).transfer(await probe.getAddress(), 10);
  });

  async function buyReceipt() {
    await notes.connect(alice).purchaseFromPrimaryMarket(
      [{ noteId: 1, shares: 4 }], await probe.getAddress(), await receipt.getAddress(), 1, 4);
  }

  it("rejects a refund that pays cash without taking the receipt", async function () {
    await buyReceipt();
    await probe.setPullOnRefund(false);
    await expect(notes.connect(alice).refundIntoNote(2, await probe.getAddress()))
      .to.be.revertedWithCustomError(notes, "UnexpectedAmount");
    expect((await notes.notes(2)).amount).to.equal(4);
    expect(await receipt.balanceOf(await notes.getAddress(), 1)).to.equal(4);
  });

  it("redeems principal after earned reimbursement falls below what was already withdrawn", async function () {
    await buyReceipt();
    await probe.setEarned(4);
    await notes.connect(alice).claimReimbursementIntoNote(2, await probe.getAddress());
    await probe.setEarned(1);
    expect(await notes.claimableReimbursement(2)).to.equal(0);
    await expect(notes.connect(alice).redeemPoolIntoNote(2, await probe.getAddress()))
      .to.emit(notes, "PoolPrincipalRedeemedIntoNote")
      .withArgs(alice.address, await probe.getAddress(), 2, 4, 4);
    expect((await notes.notes(2)).donor).to.equal(ethers.ZeroAddress);
  });

  it("rejects a redeem that adds a second token's balance delta", async function () {
    await buyReceipt();
    await probe.setEarned(3);
    await probe.setSwitchTokenOnWithdraw(true);
    await expect(notes.connect(alice).redeemPoolIntoNote(2, await probe.getAddress()))
      .to.be.revertedWithCustomError(notes, "UnexpectedAmount");
    expect((await notes.notes(2)).amount).to.equal(4);
  });
});
