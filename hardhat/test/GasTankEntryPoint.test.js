import { expect } from "chai";
import hre from "hardhat";
import { deploySponsoredBuyMarket } from "./helpers/sponsoredBuy.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const entryPointArtifact = require("@account-abstraction/contracts/artifacts/EntryPoint.json");
const { ethers } = hre;

describe("Gas tank real EntryPoint prefunding", function () {
  for (const kind of ["Deployer", "Statement"]) {
    it(`${kind} shares small funding and rebalances a depleted face`, async function () {
      const [owner, target, stranger] = await ethers.getSigners();
      const ep = await (await ethers.getContractFactory("MockEntryPoint")).deploy();
      const tank = await (await ethers.getContractFactory(`${kind}GasTank`)).deploy(
        target.address, ethers.parseEther("1"), 3600, ...(kind === "Deployer" ? [0] : []),
      );
      const face07 = await (await ethers.getContractFactory(`${kind}GasTankPaymaster`)).deploy(ep, tank);
      const face06 = await (await ethers.getContractFactory(`${kind}GasTankPaymasterV06`)).deploy(ep, tank);
      await tank.addPaymasterFace(face07);
      await tank.addPaymasterFace(face06);
      const amount = ethers.parseEther("0.0002");
      await tank.fundTank(owner.address, { value: amount });
      expect(await ep.balanceOf(face07)).to.equal(amount / 2n);
      expect(await ep.balanceOf(face06)).to.equal(amount / 2n);
      expect(await tank.tankBalance(owner.address)).to.equal(amount);

      // Simulate EntryPoint consuming the v0.6 float while the vault is empty.
      const faceSigner = await ethers.getImpersonatedSigner(await face06.getAddress());
      await ethers.provider.send("hardhat_setBalance", [faceSigner.address, "0xDE0B6B3A7640000"]);
      await ep.connect(faceSigner).withdrawTo(owner.address, amount / 2n);
      await ethers.provider.send("hardhat_stopImpersonatingAccount", [faceSigner.address]);
      await expect(tank.connect(stranger).rebalanceFaceDeposits()).to.be.revertedWithCustomError(tank, "OwnableUnauthorizedAccount");
      await tank.rebalanceFaceDeposits();
      expect(await ep.balanceOf(face07)).to.equal(amount / 4n);
      expect(await ep.balanceOf(face06)).to.equal(amount / 4n);

      // Permissionless replenishment can refill both faces from fresh treasury ETH.
      const floor = await tank.faceDepositFloor();
      await owner.sendTransaction({ to: await tank.getAddress(), value: floor * 2n });
      await tank.connect(stranger).replenishFaceDeposits();
      expect(await ep.balanceOf(face07)).to.equal(floor);
      expect(await ep.balanceOf(face06)).to.equal(floor);

      const sponsorBal = await tank.tankBalance(owner.address);
      const tankEth = await ethers.provider.getBalance(await tank.getAddress());
      await expect(tank.topUpFace(stranger.address, floor)).to.be.revertedWithCustomError(tank, "NotPaymasterFace");
      expect(await tank.tankBalance(owner.address)).to.equal(sponsorBal);
      expect(await ethers.provider.getBalance(await tank.getAddress())).to.equal(tankEth);
    });

    it(`${kind} v0.6 face can manage its own stake`, async function () {
      const [owner, stranger] = await ethers.getSigners();
      const ep = await new ethers.ContractFactory(entryPointArtifact.abi, entryPointArtifact.bytecode, owner).deploy();
      const tank = await (await ethers.getContractFactory(`${kind}GasTank`)).deploy(
        owner.address, ethers.parseEther("1"), 3600, ...(kind === "Deployer" ? [0] : []),
      );
      const face = await (await ethers.getContractFactory(`${kind}GasTankPaymasterV06`)).deploy(ep, tank);
      await expect(face.connect(stranger).addStake(1, { value: 1n })).to.be.revertedWithCustomError(face, "OwnableUnauthorizedAccount");
      await face.addStake(1, { value: 1000n });
      expect((await ep.getDepositInfo(face)).stake).to.equal(1000n);
      await expect(face.connect(stranger).unlockStake()).to.be.revertedWithCustomError(face, "OwnableUnauthorizedAccount");
      await face.unlockStake();
      await ethers.provider.send("evm_increaseTime", [2]);
      await ethers.provider.send("evm_mine", []);
      await expect(face.connect(stranger).withdrawStake(stranger.address)).to.be.revertedWithCustomError(face, "OwnableUnauthorizedAccount");
      await face.withdrawStake(owner.address);
      expect((await ep.getDepositInfo(face)).stake).to.equal(0n);
    });

    it(`${kind} v0.7 face sponsors an operation when the vault has prefunded the EntryPoint deposit`, async function () {
      const [owner, target] = await ethers.getSigners();
      const ep = await new ethers.ContractFactory(entryPointArtifact.abi, entryPointArtifact.bytecode, owner).deploy();
      const account = await (await ethers.getContractFactory("GasTankTestAccount")).deploy();
      const tankFactory = await ethers.getContractFactory(`${kind}GasTank`);
      const token = kind === "Deployer" ? await ethers.deployContract("MockWETH") : null;
      const tank = await tankFactory.deploy(token?.target ?? target.address, ethers.parseEther("1"), 3600, ...(kind === "Deployer" ? [0] : []));
      await tank.setAllowedAccountCodehash(ethers.keccak256(await ethers.provider.getCode(account)), true);
      const face = await (await ethers.getContractFactory(`${kind}GasTankPaymaster`)).deploy(ep, tank);
      await tank.addPaymasterFace(face);
      if (token) await token.mint(account.target, 100);
      const anchor = token ? await deploySponsoredBuyMarket(ethers, token, account) : ethers.id("statement");
      await tank.enroll(anchor);
      await tank.fundTank(owner.address, { value: ethers.parseEther("0.02") });
      expect(await ep.balanceOf(face)).to.equal(await tank.faceDepositFloor());
      const inner = kind === "Deployer"
        ? new ethers.Interface(["function buyERC1155(address,address,uint256[],uint256[],bytes)"]).encodeFunctionData("buyERC1155", [await account.getAddress(), target.address, [1], [1], "0x"])
        : new ethers.Interface(["function setBelief(bytes32,uint8)"]).encodeFunctionData("setBelief", [anchor, 1]);
      const op = {
        sender: await account.getAddress(), nonce: 0, initCode: "0x",
        callData: account.interface.encodeFunctionData("execute", [token ? anchor : target.address, 0, inner]),
        accountGasLimits: ethers.solidityPacked(["uint128", "uint128"], [200000, 100000]),
        preVerificationGas: 50000,
        gasFees: ethers.solidityPacked(["uint128", "uint128"], [1000000000, 1000000000]),
        paymasterAndData: ethers.solidityPacked(
          ["address", "uint128", "uint128", kind === "Deployer" ? "address" : "bytes32"],
          [await face.getAddress(), 500000, 100000, anchor],
        ),
        signature: "0x",
      };
      const tx = await ep.handleOps([op], owner.address);
      const receipt = await tx.wait();
      const parsed = receipt.logs
        .map((log) => { try { return ep.interface.parseLog(log); } catch { return null; } })
        .find((ev) => ev && ev.name === "UserOperationEvent");
      expect(parsed).to.not.equal(undefined);
      expect(parsed.args.success).to.equal(true);
    });
  }

  it("v0.6 mock face is topped up on fund and when added after funding", async function () {
    const [owner, target] = await ethers.getSigners();
    const MockEntryPoint = await ethers.getContractFactory("MockEntryPoint");
    const ep06 = await MockEntryPoint.deploy();
    const ep07 = await MockEntryPoint.deploy();
    const tank = await (await ethers.getContractFactory("DeployerGasTank")).deploy(
      target.address, ethers.parseEther("1"), 3600, 0,
    );
    const face07 = await (await ethers.getContractFactory("DeployerGasTankPaymaster")).deploy(ep07, tank);
    await tank.addPaymasterFace(face07);
    await tank.fundTank(owner.address, { value: ethers.parseEther("0.05") });
    const floor = await tank.faceDepositFloor();
    expect(await ep07.balanceOf(face07)).to.equal(floor);
    const face06 = await (await ethers.getContractFactory("DeployerGasTankPaymasterV06")).deploy(ep06, tank);
    await tank.addPaymasterFace(face06);
    expect(await ep06.balanceOf(face06)).to.equal(floor);
    expect(await ethers.provider.getBalance(await tank.getAddress())).to.equal(ethers.parseEther("0.05") - floor - floor);
  });
});
