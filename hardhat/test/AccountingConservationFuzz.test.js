import { expect } from "chai";
import hre from "hardhat";

const { ethers } = hre;

// Seeded search, not a flaky fuzzer. Change the seed to explore a new corpus.
const SEED = 0x5eed;
const STEPS = 40;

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

describe("Assurance contract conservation fuzz", function () {
  it("seeded buy/refund sequences conserve payment tokens, receipts, and progress", async function () {
    const [owner, recipient, alice, bob, charlie] = await ethers.getSigners();
    const buyers = [alice, bob, charlie];
    const random = mulberry32(SEED);

    const PremintingERC20 = await ethers.getContractFactory("PremintingERC20");
    const paymentToken = await PremintingERC20.deploy(owner.address, "PT", "PT", "ipfs://pt");
    for (const signer of [owner, recipient, ...buyers]) {
      await paymentToken.connect(owner).mint(signer.address, ethers.parseEther("10000"));
    }
    const PremintingERC1155 = await ethers.getContractFactory("PremintingERC1155");
    const erc1155 = await PremintingERC1155.deploy(owner.address, "https://x/{id}.json", "ipfs://x");
    await erc1155.mintBatch(owner.address, [1], [1000]);

    const latest = await ethers.provider.getBlock("latest");
    const deadline = latest.timestamp + 30 * 86400;
    const Assurance = await ethers.getContractFactory("MultiERC1155AssuranceContract");
    const ac = await Assurance.deploy(
      owner.address,
      recipient.address,
      await paymentToken.getAddress(),
      await erc1155.getAddress(),
      "ipfs://meta"
    );
    const Condition = await ethers.getContractFactory("ValueThresholdCondition");
    const condition = await Condition.deploy(await ac.getAddress(), ethers.parseEther("1000000"), deadline);
    await ac.connect(owner).setCondition(await condition.getAddress());
    await erc1155.connect(owner).setReceiptTransferBridge(await ac.getAddress(), true);
    await erc1155.connect(owner).safeBatchTransferFrom(owner.address, await ac.getAddress(), [1], [100], "0x");

    await expect(ac.connect(alice).setPricesERC1155([1], [ethers.parseEther("0.5")])).to.be.reverted;
    const price = ethers.parseEther("0.5");
    await ac.connect(owner).setPricesERC1155([1], [price]);
    await expect(ac.connect(bob).setPricesERC1155([2], [price])).to.be.reverted;

    const watched = [alice, bob, charlie, recipient];
    const startPayment = await paymentSum(paymentToken, ac, watched);
    const startReceipts = await erc1155.balanceOf(await ac.getAddress(), 1);
    const held = new Map(buyers.map((buyer) => [buyer.address, 0]));
    let contributed = 0n;
    let refunded = 0n;

    for (let step = 0; step < STEPS; step += 1) {
      const buyer = buyers[Math.floor(random() * buyers.length)];
      const count = 1 + Math.floor(random() * 3);
      if (random() < 0.7) {
        const cost = price * BigInt(count);
        await paymentToken.connect(buyer).approve(await ac.getAddress(), cost);
        await ac.connect(buyer).buyERC1155(buyer.address, await erc1155.getAddress(), [1], [count], "0x");
        held.set(buyer.address, held.get(buyer.address) + count);
        contributed += cost;
      } else if (held.get(buyer.address) > 0) {
        const refundCount = Math.min(held.get(buyer.address), count);
        await erc1155.connect(buyer).setApprovalForAll(await ac.getAddress(), true);
        try {
          await ac.connect(buyer).refundERC1155(buyer.address, await erc1155.getAddress(), [1], [refundCount], "0x");
          held.set(buyer.address, held.get(buyer.address) - refundCount);
          refunded += price * BigInt(refundCount);
        } catch {
          // Refunds before failure are supposed to revert. That is not an invariant break.
        }
      }
    }

    expect(await ac.getAssuranceContractProgress()).to.equal(contributed - refunded);
    expect(await paymentSum(paymentToken, ac, watched)).to.equal(startPayment);
    let receipts = await erc1155.balanceOf(await ac.getAddress(), 1);
    for (const buyer of buyers) receipts += await erc1155.balanceOf(buyer.address, 1);
    expect(receipts).to.equal(startReceipts);

    if (process.env.COMMONALITY_INVARIANT_FIXTURE === "break") {
      expect(await ac.getAssuranceContractProgress()).to.equal(contributed - refunded + 1n);
    }
  });
});

async function paymentSum(token, ac, signers) {
  let total = await token.balanceOf(await ac.getAddress());
  for (const signer of signers) total += await token.balanceOf(signer.address);
  return total;
}
