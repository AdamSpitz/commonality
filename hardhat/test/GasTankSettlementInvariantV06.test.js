import { expect } from "chai";
import hre from "hardhat";
import { deploySponsoredBuyMarket } from "./helpers/sponsoredBuy.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const entryPointArtifact = require("./vendor/EntryPointV06.json");
const { ethers } = hre;

// Real eth-infinitism EntryPoint 0.6.0 bytecode (test deploy only).
// Same settlement rule as the v0.7 suite: validation reserves maxCost, postOp
// refunds the unused quote after the v0.6 buffer, and a second op cannot reuse it.
describe("Sponsored-gas settlement never spends another sponsor's balance (real EntryPoint v0.6)", function () {
  for (const kind of ["Deployer", "Statement"]) {
    it(`${kind}: two sponsors, shared bundle, failed op, reserves maxCost`, async function () {
      const [owner, sponsorA, sponsorB] = await ethers.getSigners();
      const ep = await new ethers.ContractFactory(entryPointArtifact.abi, entryPointArtifact.bytecode, owner).deploy();
      const account = await (await ethers.getContractFactory("GasTankTestAccountV06")).deploy();
      const token = kind === "Deployer" ? await ethers.deployContract("MockWETH") : null;
      const target = token?.target ?? ethers.Wallet.createRandom().address;
      if (token) await token.mint(account.target, 100);
      const tank = await (await ethers.getContractFactory(`${kind}GasTank`)).deploy(
        target, ethers.parseEther("1"), 3600, ...(kind === "Deployer" ? [0] : []),
      );
      await tank.setAllowedAccountCodehash(ethers.keccak256(await ethers.provider.getCode(account)), true);
      const face = await (await ethers.getContractFactory(`${kind}GasTankPaymasterV06`)).deploy(ep, tank);
      await tank.addPaymasterFace(face);

      const anchorA = token ? await deploySponsoredBuyMarket(ethers, token, account) : ethers.id("statement-a");
      const anchorB = token ? await deploySponsoredBuyMarket(ethers, token, account) : ethers.id("statement-b");
      await tank.connect(sponsorA).enroll(anchorA);
      await tank.connect(sponsorB).enroll(anchorB);
      await tank.fundTank(sponsorA.address, { value: ethers.parseEther("0.05") });
      await tank.fundTank(sponsorB.address, { value: ethers.parseEther("0.05") });
      await ep.depositTo(face, { value: ethers.parseEther("0.2") });

      const innerFor = (anchor) => kind === "Deployer"
        ? {
          to: anchor,
          data: new ethers.Interface(["function buyERC1155(address,address,uint256[],uint256[],bytes)"])
            .encodeFunctionData("buyERC1155", [account.target, owner.address, [1], [1], "0x"]),
        }
        : {
          to: target,
          data: new ethers.Interface(["function setBelief(bytes32,uint8)"]).encodeFunctionData("setBelief", [anchor, 1]),
        };
      let nonce = 0n;
      const fee = ethers.parseUnits("3", "gwei");
      const op = (anchor, { callGasLimit = 80_000n, verificationGasLimit = 400_000n } = {}) => {
        const inner = innerFor(anchor);
        return {
          sender: account.target,
          nonce: nonce++,
          initCode: "0x",
          callData: account.interface.encodeFunctionData("execute", [inner.to, 0, inner.data]),
          callGasLimit,
          verificationGasLimit,
          preVerificationGas: 50_000n,
          maxFeePerGas: fee,
          maxPriorityFeePerGas: ethers.parseUnits("1", "gwei"),
          paymasterAndData: ethers.solidityPacked(
            ["address", kind === "Deployer" ? "address" : "bytes32"],
            [face.target, anchor],
          ),
          signature: "0x",
        };
      };

      const sponsors = [sponsorA.address, sponsorB.address];
      const balances = async () => Promise.all(sponsors.map((s) => tank.tankBalance(s)));
      const assertPotCoversBalances = async () => {
        const custody = (await ethers.provider.getBalance(tank.target)) + (await ep.balanceOf(face));
        expect(custody).to.be.gte(await tank.totalTankBalance());
        const [a, b] = await balances();
        expect(await tank.totalTankBalance()).to.equal(a + b);
      };

      const runBundle = async (ops, sponsorOf) => {
        const before = await balances();
        const reserved = [];
        for (const userOp of ops) {
          const required = (userOp.callGasLimit + userOp.verificationGasLimit + userOp.preVerificationGas)
            * userOp.maxFeePerGas;
          reserved.push(required);
        }
        const receipt = await (await ep.handleOps(ops, owner.address)).wait();
        const events = receipt.logs
          .map((log) => { try { return ep.interface.parseLog(log); } catch { return null; } })
          .filter((ev) => ev && ev.name === "UserOperationEvent");
        expect(events.length).to.equal(ops.length);
        const charged = [0n, 0n];
        events.forEach((ev, i) => { charged[sponsorOf[i]] += ev.args.actualGasCost; });
        const after = await balances();
        for (const i of [0, 1]) {
          const paid = before[i] - after[i];
          expect(paid, `sponsor ${i} underpaid`).to.be.gte(charged[i]);
          expect(paid, `sponsor ${i} paid more than reserved maxCost`).to.be.lte(
            reserved.filter((_, idx) => sponsorOf[idx] === i).reduce((sum, n) => sum + n, 0n),
          );
        }
        await assertPotCoversBalances();
        return events;
      };

      await runBundle([op(anchorA), op(anchorB), op(anchorA)], [0, 1, 0]);

      const topUpBalances = await balances();
      await ep.depositTo(face, { value: ethers.parseEther("0.5") });
      await assertPotCoversBalances();
      expect(await balances()).to.deep.equal(topUpBalances);

      const events = await runBundle(
        [op(anchorA, { callGasLimit: 1000n }), op(anchorB)],
        [0, 1],
      );
      expect(events[0].args.success).to.equal(false);
      expect(events[1].args.success).to.equal(true);

      const beforeReject = await balances();
      const tooBig = op(anchorA, { verificationGasLimit: 500_000n });
      tooBig.maxFeePerGas = ethers.parseUnits("100", "gwei");
      await expect(ep.handleOps([tooBig], owner.address)).to.be.reverted;
      expect(await balances()).to.deep.equal(beforeReject);
    });
  }
});
