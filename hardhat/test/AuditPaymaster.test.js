import { expect } from "chai";
import hre from "hardhat";
const { ethers } = hre;

describe("Audit: paymaster fee and deposit boundaries", function () {
  for (const kind of ["Deployer", "Statement"]) {
    for (const version of ["", "V06"]) {
      it(`${kind} ${version || "v0.7"} rejects inflated fees before spending sponsor funds`, async function () {
        const [owner] = await ethers.getSigners();
        const ep = await ethers.deployContract("MockEntryPoint");
        const tank = await ethers.deployContract(`${kind}GasTank`, [owner.address, 0, 0, ...(kind === "Deployer" ? [0] : [])]);
        const face = await ethers.deployContract(`${kind}GasTankPaymaster${version}`, [ep.target, tank.target]);
        const base = {
          sender: owner.address, nonce: 0, initCode: "0x", callData: "0x", paymasterAndData: "0x", signature: "0x",
          accountGasLimits: ethers.ZeroHash, preVerificationGas: 0, gasFees: ethers.ZeroHash,
          callGasLimit: 0, verificationGasLimit: 0, maxFeePerGas: 0, maxPriorityFeePerGas: 0,
        };
        for (const [maxFee, tip, txFee] of [
          [101n * 10n ** 9n, 0n, 102n * 10n ** 9n],
          [4n * 10n ** 9n, 3n * 10n ** 9n, 4n * 10n ** 9n],
          [1n * 10n ** 9n, 2n * 10n ** 9n, 2n * 10n ** 9n],
        ]) {
          const op = { ...base, maxFeePerGas: maxFee, maxPriorityFeePerGas: tip,
            gasFees: ethers.solidityPacked(["uint128", "uint128"], [tip, maxFee]) };
          const call = version ? ep.validatePaymasterUserOpV06(face.target, op, 1, { gasPrice: txFee })
            : ep.validatePaymasterUserOp(face.target, op, 1, { gasPrice: txFee });
          await expect(call).to.be.revertedWithCustomError(face, "SponsoredGasFeeTooHigh");
        }
        expect(await tank.tankBalance(owner.address)).to.equal(0);
      });
    }

    it(`${kind} rejects a face attached to a different vault and has no owner deposit withdrawal`, async function () {
      const [owner] = await ethers.getSigners();
      const ep = await ethers.deployContract("MockEntryPoint");
      const args = [owner.address, 0, 0, ...(kind === "Deployer" ? [0] : [])];
      const tank = await ethers.deployContract(`${kind}GasTank`, args);
      const other = await ethers.deployContract(`${kind}GasTank`, args);
      const face = await ethers.deployContract(`${kind}GasTankPaymaster`, [ep.target, other.target]);
      await expect(tank.addPaymasterFace(face.target)).to.be.revertedWithCustomError(tank, "InvalidPaymasterFace");
      await other.addPaymasterFace(face.target);
      await other.fundTank(owner.address, { value: 1000 });
      const unsafe = new ethers.Contract(face.target, ["function withdrawTo(address,uint256)"], owner);
      await expect(unsafe.withdrawTo(owner.address, 1000)).to.be.reverted;
      expect(await ep.balanceOf(face.target)).to.equal(1000);
    });
  }
});
