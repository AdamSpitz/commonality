import { expect } from "chai";
import hre from "hardhat";

const { ethers } = hre;

describe("NudgePublications", function () {
  it("publishes a nonzero batch digest for the caller", async function () {
    const [, nudger] = await ethers.getSigners();
    const publications = await ethers.deployContract("NudgePublications");
    const batchDigest = ethers.id("bafy-test-batch");

    await expect(publications.connect(nudger).publishNudgeBatch(batchDigest))
      .to.emit(publications, "NudgesPublished")
      .withArgs(nudger.address, batchDigest);
  });

  it("rejects the zero batch digest", async function () {
    const publications = await ethers.deployContract("NudgePublications");

    await expect(publications.publishNudgeBatch(ethers.ZeroHash))
      .to.be.revertedWithCustomError(publications, "InvalidBatchDigest");
  });
});
