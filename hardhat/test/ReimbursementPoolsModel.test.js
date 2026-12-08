import assert from "node:assert/strict";
import { ExactPoolModel, Rational } from "./helpers/reimbursementPoolsModel.js";

function funded() {
  const m = new ExactPoolModel();
  m.scout(0, 4n);
  m.scout(1, 6n);
  m.noteSuccess();
  return m;
}

describe("Reimbursement pools: frozen-share oracle", function () {
  it("splits every repayment by the shares frozen at the first reimbursement", function () {
    const m = funded();
    m.reimburse("payer", 5n);
    m.reimburse("payer", 5n);
    assert.equal(m.withdrawable(0), 4n);
    assert.equal(m.withdrawable(1), 6n);
    m.assertInvariants();
  });

  it("lets a scout forgo before the first reimbursement, and not after", function () {
    const before = funded();
    before.forgo(0, 4n);
    before.reimburse("payer", 6n);
    assert.equal(before.withdrawable(0), 0n);
    assert.equal(before.withdrawable(1), 6n);
    assert.throws(() => before.forgo(1, 1n), /reimbursement already started/);

    const after = funded();
    after.reimburse("payer", 1n);
    assert.throws(() => after.forgo(0, 1n), /reimbursement already started/);
  });

  it("floors each holder's share and never promises more than was paid", function () {
    const m = new ExactPoolModel();
    m.scout(0, 1n);
    m.scout(1, 1n);
    m.scout(2, 1n);
    m.noteSuccess();
    m.reimburse("payer", 1n);
    const cash = [0, 1, 2].reduce((sum, id) => sum + m.withdrawable(id), 0n);
    assert.equal(cash, 0n);
    assert(new Rational(1n, 3n).floor() === 0n);
    m.assertInvariants();
    m.reimburse("payer", 2n);
    assert.equal([0, 1, 2].reduce((sum, id) => sum + m.withdrawable(id), 0n), 3n);
  });

  it("pays unreimbursed principal, the reimburser, and donations from a released pot", function () {
    const m = new ExactPoolModel();
    m.scout(0, 100n);
    m.donate(1, 40n);
    m.noteSuccess();
    m.reimburse("payer", 60n);
    m.release();
    assert.equal(m.redeem(0), 40n);
    assert.equal(m.redeem(1), 40n);
    assert.equal(m.redeem("payer"), 60n);
    assert.equal(m.withdraw(0), 60n);
    assert.equal(m.pot, 0n);
    m.assertInvariants();
  });

  it("keeps earned reimbursement withdrawable after the recipient claims the pot", function () {
    const m = funded();
    assert.equal(m.claim(), 10n);
    m.reimburse("payer", 4n, { requirePotOpen: false });
    assert.equal(m.withdraw(0), 1n);
    assert.equal(m.withdraw(1), 2n);
    m.assertInvariants();
  });

  it("refunds a forgoer's donation if the project fails", function () {
    const m = new ExactPoolModel();
    m.scout(0, 4n);
    m.forgoAll(0);
    m.fail();
    assert.equal(m.refund(0, 4n), 4n);
    assert.equal(m.pot, 0n);
    m.assertInvariants();
  });

  it("bounds dust on randomized frozen-share histories", function () {
    let seed = 7;
    const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
    for (let trial = 0; trial < 30; trial++) {
      const m = new ExactPoolModel();
      const count = 2 + random(4);
      for (let i = 0; i < count; i++) m.scout(i, 1n + BigInt(random(50)));
      if (random(2) === 0) m.forgo(0, 1n + BigInt(random(Number(m.holder(0).shares))));
      m.noteSuccess();
      const budget = m.totalScoutShares;
      let left = budget;
      while (left > 0n) {
        const amount = 1n + BigInt(random(Number(left)));
        m.reimburse("payer", amount);
        left -= amount;
        m.assertInvariants();
      }
      let earned = 0n;
      for (let i = 0; i < count; i++) earned += m.withdrawable(i);
      assert(budget - earned < BigInt(count), "dust is at most one unit per holder");
    }
  });
});
