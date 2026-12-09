import { expect } from "chai";
import hre from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

const { ethers } = hre;

// Seeded search, not a flaky fuzzer. Change the seed to explore a new corpus.
// 0x71ed: mixed. 0x71e0: warp-heavy. 0x71e1: revoke-heavy. Extra seeds: COMMONALITY_EXTRA_SEEDS.
const SEEDS = [0x71ed, 0x71e0, 0x71e1, ...(process.env.COMMONALITY_EXTRA_SEEDS || "").split(",").filter(Boolean).map(Number)];
const STEPS = 36;
const MINT = 1_000_000n;
const AMOUNT = 1_000n;
const PERIOD = 60;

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

describe("Recurring pledge conservation fuzz", function () {
  for (const seed of SEEDS) {
  it(`seed ${seed}: create, warp, execute, cancel, and revoke sequences conserve tokens`, async function () {
    const [alice, bob, carol] = await ethers.getSigners();
    const pledgers = [alice, bob];
    const random = mulberry32(seed);

    const factory = await ethers.deployContract("AssuranceContractFactory");
    const notes = await ethers.deployContract("DelegatableNotes", [await factory.getAddress()]);
    const pledges = await ethers.deployContract("RecurringPledges", [await notes.getAddress()]);
    await notes.setRecurringPledgeRegistry(await pledges.getAddress());
    const token = await ethers.deployContract("FreeERC20", ["Test USD", "USDZZZ", 6]);
    for (const pledger of pledgers) await token.mintTo(pledger.address, MINT);

    const start = MINT * BigInt(pledgers.length);
    const budget = AMOUNT * 40n;
    const pulled = new Map(pledgers.map((pledger) => [pledger.address, 0n]));
    const revoked = new Map(pledgers.map((pledger) => [pledger.address, false]));
    const open = [];
    for (const pledger of pledgers) {
      await token.connect(pledger).approve(await notes.getAddress(), budget);
    }

    async function conserved() {
      let wallets = 0n;
      for (const pledger of pledgers) {
        wallets += await token.balanceOf(pledger.address);
        const allowance = await token.allowance(pledger.address, await notes.getAddress());
        const inNotes = pulled.get(pledger.address);
        expect(await token.balanceOf(pledger.address) + inNotes).to.equal(MINT);
        if (revoked.get(pledger.address)) {
          expect(allowance).to.equal(0n);
        } else {
          expect(allowance + inNotes).to.equal(budget);
        }
      }
      expect(wallets + await token.balanceOf(await notes.getAddress())).to.equal(start);
    }

    for (let step = 0; step < STEPS; step += 1) {
      const roll = random();
      const pledger = pledgers[Math.floor(random() * pledgers.length)];
      if (roll < 0.25 && open.length < 6 && !revoked.get(pledger.address)) {
        if (budget - pulled.get(pledger.address) < AMOUNT) continue;
        const id = await pledges.nextPledgeId();
        await pledges.connect(pledger).createStandingPledge(
          carol.address, await token.getAddress(), AMOUNT, PERIOD, "bafy-cause", 10,
        );
        pulled.set(pledger.address, pulled.get(pledger.address) + AMOUNT);
        open.push({ id, pledger: pledger.address, active: true });
      } else if (roll < 0.5) {
        await time.increase(PERIOD);
      } else if (roll < 0.7 && open.length > 0) {
        const pledge = open[Math.floor(random() * open.length)];
        if (!pledge.active) continue;
        const before = await token.balanceOf(await notes.getAddress());
        try {
          await pledges.executeDue(pledge.id);
          pulled.set(pledge.pledger, pulled.get(pledge.pledger) + AMOUNT);
          expect(await token.balanceOf(await notes.getAddress())).to.equal(before + AMOUNT);
        } catch {
          expect(await token.balanceOf(await notes.getAddress())).to.equal(before);
        }
      } else if (roll < 0.85 && open.length > 0) {
        const pledge = open[Math.floor(random() * open.length)];
        if (!pledge.active) continue;
        const owner = pledgers.find((signer) => signer.address === pledge.pledger);
        await pledges.connect(owner).cancelStandingPledge(pledge.id);
        pledge.active = false;
        await time.increase(PERIOD);
        await expect(pledges.executeDue(pledge.id)).to.be.revertedWithCustomError(pledges, "PledgeInactive");
      } else {
        if (revoked.get(pledger.address)) {
          await token.connect(pledger).approve(await notes.getAddress(), budget - pulled.get(pledger.address));
          revoked.set(pledger.address, false);
        } else {
          await token.connect(pledger).approve(await notes.getAddress(), 0);
          revoked.set(pledger.address, true);
        }
      }
      await conserved();
    }

    await conserved();
    expect(await token.balanceOf(await notes.getAddress())).to.equal(
      [...pulled.values()].reduce((sum, amount) => sum + amount, 0n),
    );
  });
  }
});
