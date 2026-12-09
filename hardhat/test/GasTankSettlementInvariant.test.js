import { expect } from "chai";
import hre from "hardhat";
import { deploySponsoredBuyMarket } from "./helpers/sponsoredBuy.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const entryPointArtifact = require("@account-abstraction/contracts/artifacts/EntryPoint.json");
const { ethers } = hre;

// The guarantee from specs/decisions/0032-sponsored-gas-postop-buffer.md:
//   1. Each sponsor pays at least what the EntryPoint finally charged for their operation.
//   2. So the ETH the tank controls always covers every sponsor's balance.
// Run against the real v0.7 EntryPoint, not the mock, because the mock reports no gas price.
//
// `npm run hardhat:coverage` rewrites these contracts and the Deployer bundle can then fail
// with EntryPoint AA33. That failure is the coverage tool, not a product bug. The same test
// passes under `npm run hardhat:test:raw`. Do not skip it, mark it expected, or loosen the
// assertion to make the coverage run green. See workflow/contract-coverage-baseline.md.
describe("Sponsored-gas settlement never spends another sponsor's balance (real EntryPoint v0.7)", function () {
  for (const kind of ["Deployer", "Statement"]) {
    it(`${kind}: two sponsors, shared bundle, failed op, large unused gas, concurrent top-up`, async function () {
      const [owner, sponsorA, sponsorB, beneficiary] = await ethers.getSigners();
      const ep = await new ethers.ContractFactory(entryPointArtifact.abi, entryPointArtifact.bytecode, owner).deploy();
      const account = await (await ethers.getContractFactory("GasTankTestAccount")).deploy();
      const token = kind === "Deployer" ? await ethers.deployContract("MockWETH") : null;
      const target = token?.target ?? ethers.Wallet.createRandom().address;
      if (token) await token.mint(account.target, 100);
      const tank = await (await ethers.getContractFactory(`${kind}GasTank`)).deploy(
        target, ethers.parseEther("1"), 3600, ...(kind === "Deployer" ? [0] : []),
      );
      await tank.setAllowedAccountCodehash(ethers.keccak256(await ethers.provider.getCode(account)), true);
      const face = await (await ethers.getContractFactory(`${kind}GasTankPaymaster`)).deploy(ep, tank);
      await tank.addPaymasterFace(face);

      // Each sponsor owns one anchor (a project or a statement).
      const anchorA = token ? await deploySponsoredBuyMarket(ethers, token, account) : ethers.id("statement-a");
      const anchorB = token ? await deploySponsoredBuyMarket(ethers, token, account) : ethers.id("statement-b");
      await tank.connect(sponsorA).enroll(anchorA);
      await tank.connect(sponsorB).enroll(anchorB);
      await tank.fundTank(sponsorA.address, { value: ethers.parseEther("0.01") });
      await tank.fundTank(sponsorB.address, { value: ethers.parseEther("0.01") });

      const innerFor = (anchor) => kind === "Deployer"
        ? { to: anchor, data: new ethers.Interface(["function buyERC1155(address,address,uint256[],uint256[],bytes)"]).encodeFunctionData("buyERC1155", [account.target, beneficiary.address, [1], [1], "0x"]) }
        : { to: target, data: new ethers.Interface(["function setBelief(bytes32,uint8)"]).encodeFunctionData("setBelief", [anchor, 1]) };
      const anchorType = kind === "Deployer" ? "address" : "bytes32";
      let nonce = 0;
      const op = (anchor, { callGas = 200000, postOpGas = 80000 } = {}) => {
        const inner = innerFor(anchor);
        return {
          sender: account.target, nonce: nonce++, initCode: "0x",
          callData: account.interface.encodeFunctionData("execute", [inner.to, 0, inner.data]),
          accountGasLimits: ethers.solidityPacked(["uint128", "uint128"], [100000, callGas]),
          preVerificationGas: 50000,
          gasFees: ethers.solidityPacked(["uint128", "uint128"], [ethers.parseUnits("1", "gwei"), ethers.parseUnits("2", "gwei")]),
          paymasterAndData: ethers.solidityPacked(["address", "uint128", "uint128", anchorType], [face.target, token ? 500000 : 350000, postOpGas, anchor]),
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

      // Runs a bundle and checks each sponsor paid at least the EntryPoint's final charge.
      const runBundle = async (ops, sponsorOf) => {
        const before = await balances();
        const receipt = await (await ep.handleOps(ops, owner.address)).wait();
        const refunds = receipt.logs
          .filter((log) => log.address === tank.target && log.topics[0] === tank.interface.getEvent("TankRefunded").topicHash);
        expect(refunds).to.have.lengthOf(ops.length);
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
        }
        await assertPotCoversBalances();
        return events;
      };

      // Deposit maintenance: the face must prefund several ops at once. Not sponsor money.
      await ep.depositTo(face, { value: ethers.parseEther("0.1") });

      const beforeRejectedOp = await balances();
      const belowMinimum = op(anchorA, { postOpGas: 79999 });
      await expect(ep.handleOps([belowMinimum], owner.address))
        .to.be.revertedWithCustomError(ep, "FailedOpWithRevert")
        .withArgs(0, "AA33 reverted", face.interface.encodeErrorResult("SponsoredPostOpGasTooLow", [79999, 80000]));
      expect(await balances()).to.deep.equal(beforeRejectedOp);
      nonce = 0;

      // Bundle 1: both sponsors in one bundle, plus a second op for A.
      await runBundle([op(anchorA), op(anchorB), op(anchorA)], [0, 1, 0]);

      // A top-up landing between bundles must not be credited to anyone as a refund.
      const topUpBalances = await balances();
      await ep.depositTo(face, { value: ethers.parseEther("0.5") });
      await assertPotCoversBalances();
      expect(await balances()).to.deep.equal(topUpBalances);

      // Bundle 2: a failing execution (out of call gas) and a large unused-gas penalty.
      const events = await runBundle(
        [op(anchorA, { callGas: 1000 }), op(anchorB, { callGas: 2_000_000, postOpGas: 400000 })],
        [0, 1],
      );
      expect(events[0].args.success).to.equal(false);
      expect(events[1].args.success).to.equal(true);
    });
  }
});
