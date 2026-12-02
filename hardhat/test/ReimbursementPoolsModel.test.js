import assert from "node:assert/strict";
import {
  ExactPoolModel, IntegerPoolModel, Rational, SCALE, MAX_TOTAL, ceilDiv,
} from "./helpers/reimbursementPoolsModel.js";

const MODELS = [ExactPoolModel, IntegerPoolModel];
const q = n => new Rational(n);

function setup(Model, amounts) {
  const m = new Model();
  amounts.forEach((amount, id) => m.scout(id, amount));
  m.noteSuccess();
  return m;
}

const forgoTrace = [
  ["reimburse", "donor", 9n], ["forgo", 2, 3n],
  ["forgo", 0, 4n], ["forgo", 1, 1n],
  ["reimburse", "donor", 3n], ["forgo", 1, 10n],
  ["forgo", 0, 2n], ["reimburse", "donor", 1n],
];

function replay(m, trace) {
  for (const [action, ...args] of trace) {
    m[action](...args);
    m.assertInvariants();
  }
}

// Preserve the rejected specification as a regression witness, not an alternative
// implementation. This deliberately resets a rounded debt on each forgo.
function rejectedBaselineTrace() {
  let P = SCALE, U = 36n, bought = 0n;
  const holders = [12n, 20n, 4n].map(shares => ({ shares, baseline: 0n, credited: 0n }));
  for (const [action, id, amount] of forgoTrace) {
    if (action === "reimburse") {
      P = ceilDiv(P * (U - amount), U);
      U -= amount;
      bought += amount;
    } else {
      const h = holders[id];
      h.credited += h.shares * (SCALE - P) / SCALE - h.baseline;
      h.shares -= ceilDiv(amount * SCALE, P);
      U -= amount;
      h.baseline = h.shares * (SCALE - P) / SCALE;
    }
  }
  const entitled = holders.map(h => h.credited + h.shares * (SCALE - P) / SCALE - h.baseline);
  return { bought, entitled };
}

function compare(exact, integer) {
  exact.assertInvariants();
  integer.assertInvariants();
  assert.equal(integer.U, exact.U);
  // Product rounding contributes <= B*M/SCALE; each forgo removes <1 extra
  // unsold unit. Cash flooring contributes <1 more. No gas/lifetime assumption.
  for (const [id, h] of integer.holders) {
    const reference = exact.holder(id).sold;
    const earned = q(h.credited).add(new Rational(integer.numerator(h), SCALE));
    assert(earned.lte(reference), `candidate exceeds rational earned amount for ${id}`);
    const bound = q(h.forgoCount).add(new Rational(integer.purchases * MAX_TOTAL, SCALE));
    assert(reference.sub(earned).lte(bound), `fractional error bound for ${id}`);
    const cash = h.credited + integer.pending(h);
    assert(q(cash).lte(reference));
    assert(reference.sub(q(cash)).lte(bound.add(q(1n))), `cash error bound for ${id}`);
  }
}

describe("Reimbursement pools: economic oracle and integer candidate (no contract deployment)", function () {
  it("preserves the rejected baseline counterexample: 14 owed from 13 bought", function () {
    assert.deepEqual(rejectedBaselineTrace(), { bought: 13n, entitled: [5n, 8n, 1n] });
    const exact = setup(ExactPoolModel, [12n, 20n, 4n]);
    const integer = setup(IntegerPoolModel, [12n, 20n, 4n]);
    for (const operation of forgoTrace) {
      replay(exact, [operation]);
      replay(integer, [operation]);
      compare(exact, integer);
    }
    for (const id of [2, 1, 0]) integer.withdraw(id);
    integer.assertInvariants();
    assert(integer.owed >= 0n);
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const m = setup(IntegerPoolModel, [12n, 20n, 4n]);
      replay(m, forgoTrace);
      for (const id of order) {
        m.withdraw(id);
        m.assertInvariants();
      }
    }
  });

  it("fixes the original two-holder supply-inflation cycle", function () {
    const m = setup(IntegerPoolModel, [1n, 1n]);
    m.reimburse("donor", 1n);
    assert.equal(m.U, 1n);
    assert.equal(m.settle(0), 0n);
    assert.equal(m.settle(1), 0n);
    assert.equal(m.U, 1n);
    m.reimburse("donor", 1n);
    assert.equal(m.P, 0n);
    assert.equal(m.withdraw(0), 1n);
    assert.equal(m.withdraw(1), 1n);
    m.assertInvariants();
  });

  it("demonstrates that a one-unit error is possible even without forgo", function () {
    const exact = setup(ExactPoolModel, [3n]);
    const integer = setup(IntegerPoolModel, [3n]);
    exact.reimburse("donor", 1n);
    integer.reimburse("donor", 1n);
    assert.equal(exact.pending(exact.holder(0)), 1n);
    assert.equal(integer.pending(integer.holder(0)), 0n);
    compare(exact, integer);
  });

  it("sells compounded fractions, with exact rational per-holder entitlements", function () {
    const m = setup(ExactPoolModel, [10n, 90n]);
    m.reimburse("donor", 50n);
    m.reimburse("donor", 25n);
    assert.deepEqual(m.holder(0).sold, new Rational(15n, 2n));
    assert.deepEqual(m.holder(0).remaining, new Rational(5n, 2n));
    m.assertInvariants();
  });

  for (const Model of MODELS) describe(Model.name, function () {
    it("makes failure terminal even after refunds", function () {
      const m = new Model();
      m.scout(0, 10n);
      m.fail();
      m.refund(0, 4n);
      assert.throws(() => m.scout(1, 10n));
      assert.throws(() => m.donate(1, 10n));
      assert.throws(() => m.noteSuccess());
      assert.throws(() => m.claim());
      assert.throws(() => m.reimburse(1, 1n));
      assert.throws(() => m.forgoAll(0));
      assert.equal(m.refund(0, 6n), 6n);
      m.assertInvariants();
    });

    it("forgoes all fractional exposure while preserving earned fractions", function () {
      for (const claimed of [false, true]) {
        const m = setup(Model, [3n, 3n]);
        m.reimburse("donor", 1n);
        if (claimed) m.claim();
        m.forgoAll(0);
        const h = m.holder(0);
        const earned = h.credited + m.pending(h);
        const fraction = Model === IntegerPoolModel ? h.remainder : h.sold;
        assert.equal(m.unsold(0), 0n);
        assert.equal(m.forgoAll(0), 0n);
        m.reimburse("donor", m.U, { requirePotOpen: !claimed });
        assert.equal(m.withdraw(0), earned);
        assert.deepEqual(Model === IntegerPoolModel ? h.remainder : h.sold, fraction);
        if (!claimed) {
          m.release();
          m.redeem(0);
        }
        m.assertInvariants();
      }
    });

    it("forgo all before failure preserves the full receipt refund", function () {
      const m = new Model();
      m.scout(0, 10n);
      assert.equal(m.forgoAll(0), 10n);
      m.fail();
      assert.equal(m.refund(0, 10n), 10n);
      m.assertInvariants();
    });

    it("allocates the odd reimbursement identically in both withdrawal orders", function () {
      for (const order of [[0, 1], [1, 0]]) {
        const m = setup(Model, [101n, 101n]);
        m.reimburse("donor", 101n);
        for (const id of order) assert.equal(m.withdraw(id), 50n);
        assert.equal(m.owed, 1n);
        m.assertInvariants();
      }
    });

    it("gives identical cash across settlement schedules and withdrawal orders, including forgo", function () {
      const results = [];
      for (const schedule of [[], [0, 1, 2], [2, 1, 0]]) {
        const m = setup(Model, [12n, 20n, 4n]);
        for (const op of forgoTrace) {
          replay(m, [op]);
          for (const id of schedule) m.withdraw(id);
        }
        for (const id of [1, 0, 2]) m.withdraw(id);
        m.assertInvariants();
        results.push([0, 1, 2].map(id => m.holder(id).withdrawn));
      }
      assert.deepEqual(results[0], results[1]);
      assert.deepEqual(results[0], results[2]);
    });

    it("separates normal donations, replacement principal, and scout withdrawals on release", function () {
      const m = setup(Model, [100n]);
      m.donate("normal", 30n);
      m.reimburse("reimburser", 100n);
      m.release();
      assert.equal(m.redeem(0), 0n);
      assert.equal(m.withdraw(0), 100n);
      assert.equal(m.redeem("normal"), 30n);
      assert.equal(m.redeem("reimburser"), 100n);
      assert.equal(m.redeem("reimburser"), 0n);
      m.assertInvariants();
    });

    it("supports redeem then withdraw and withdraw then redeem without reviving a claim", function () {
      for (const actions of [["redeem", "withdraw"], ["withdraw", "redeem"]]) {
        const m = setup(Model, [100n]);
        m.reimburse("donor", 50n);
        m.release();
        for (const action of actions) assert.equal(m[action](0), 50n);
        assert.equal(m.withdraw(0), 0n);
        assert.equal(m.redeem(0), 0n);
        assert.equal(m.redeem("donor"), 50n);
        m.assertInvariants();
      }
    });

    it("claims only the pot once and allows reimbursement and forgo afterward", function () {
      const m = setup(Model, [100n]);
      m.donate("normal", 20n);
      m.reimburse("donor", 25n);
      assert.equal(m.claim(), 120n);
      assert.throws(() => m.claim());
      assert.throws(() => m.donate("normal", 1n));
      assert.throws(() => m.scout(0, 1n));
      m.forgo(0, 25n);
      m.reimburse("late", 50n, { requirePotOpen: false });
      // Rounded-up share removal can surrender a fractional unit; it becomes
      // one whole cash unit of dust at full buyout in the integer candidate.
      assert.equal(m.withdraw(0), Model === ExactPoolModel ? 75n : 74n);
      assert.throws(() => m.redeem("late"));
      m.assertInvariants();
    });

    it("rejects a claim ordered ahead of reimbursement unless the payer opts in", function () {
      const m = setup(Model, [100n]);
      m.claim();
      const before = [m.cash, m.totalPaid, m.U, m.owed, m.purchases];
      assert.throws(() => m.reimburse("late", 40n), /pot already claimed/);
      assert.deepEqual([m.cash, m.totalPaid, m.U, m.owed, m.purchases], before);
      assert.equal(m.reimburse("late", 40n, { requirePotOpen: false }), 40n);
      assert.equal(m.withdraw(0), 40n);
      assert.throws(() => m.redeem("late"));
      m.assertInvariants();
    });

    it("refunds a sponsored buyer after pre-success forgo, in partial receipt-value chunks", function () {
      const m = new Model();
      m.scout("buyer", 100n);
      m.donate("buyer", 20n);
      m.forgo("buyer", 60n);
      m.fail();
      assert.equal(m.refund("buyer", 70n), 70n);
      assert.equal(m.refund("buyer", 50n), 50n);
      assert.throws(() => m.refund("sponsor", 1n));
      assert.throws(() => m.refund("buyer", 1n));
      assert.throws(() => m.forgo("buyer", 1n));
      m.assertInvariants();
    });

    it("caps the payer's charge and closes payments on release", function () {
      const m = setup(Model, [10n]);
      assert.equal(m.reimburse("donor", 100n), 10n);
      assert.throws(() => m.reimburse("donor", 1n));
      m.release();
      assert.throws(() => m.reimburse("donor", 1n));
      assert.throws(() => m.reimburse("donor", 1n, { requirePotOpen: false }));
      assert.throws(() => m.donate("donor", 1n));
      assert.throws(() => m.forgo(0, 1n));
      assert.throws(() => m.fail());
      m.assertInvariants();
    });

    it("keeps overlapping scout, normal-donor, and reimburser rights separate", function () {
      const m = new Model();
      m.scout("buyer", 100n);
      m.donate("buyer", 20n);
      m.forgo("buyer", 20n);
      m.noteSuccess();
      m.reimburse("buyer", 40n);
      m.release();
      assert.equal(m.redeem("buyer"), 120n);
      assert.equal(m.withdraw("buyer"), 40n);
      m.assertInvariants();
    });

    it("enforces the lifetime payment cap, including replacement payments", function () {
      const m = new Model();
      m.scout(0, MAX_TOTAL - 1n);
      assert.throws(() => m.donate(1, 2n), /MAX_TOTAL/);
      m.noteSuccess();
      m.reimburse(1, 1n);
      assert.throws(() => m.reimburse(1, 1n), /MAX_TOTAL/);
      m.assertInvariants();
    });
  });

  it("handles a large near-buyout and the smallest reachable nonzero product", function () {
    // Leave room under the lifetime cap for both the initial scout and reimbursement.
    const initial = MAX_TOTAL / 2n;
    const exact = setup(ExactPoolModel, [initial]);
    const integer = setup(IntegerPoolModel, [initial]);
    for (const m of [exact, integer]) m.reimburse("donor", initial - 1n);
    assert(integer.P >= ceilDiv(SCALE, MAX_TOTAL));
    assert.equal(integer.unsold(0), 1n);
    compare(exact, integer);
    for (const m of [exact, integer]) {
      m.reimburse("donor", 1n);
      assert.equal(m.withdraw(0), initial);
      m.assertInvariants();
    }
  });

  it("burns zero-display exposure and identifies a residual budget with no scouts", function () {
    const m = setup(IntegerPoolModel, [1n, 1n]);
    m.reimburse("donor", 1n);
    for (const id of [0, 1]) {
      assert.equal(m.unsold(id), 0n);
      assert.equal(m.forgoAll(id), 0n);
      assert.equal(m.holder(id).shares, 0n);
      assert.equal(m.holder(id).remainder, SCALE / 2n);
    }
    assert.equal(m.totalShares, 0n);
    assert.equal(m.U, 1n);
    const before = [m.cash, m.totalPaid, m.U, m.owed, m.P];
    assert.throws(() => m.reimburse("late", 1n), /no scout exposure/);
    assert.throws(() => m.reimburse("late", 1n, { requirePotOpen: false }), /no scout exposure/);
    assert.deepEqual([m.cash, m.totalPaid, m.U, m.owed, m.P], before);
    m.release();
    for (const id of [0, 1, "donor"]) { m.redeem(id); m.withdraw(id); }
    assert.equal(m.pot, 1n);
    assert.equal(m.owed, 1n);
    m.assertInvariants();
  });

  it("bounds aggregate dust through randomized partial and full forgo histories", function () {
    let seed = 0x12345678;
    const random = n => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % n;
    };
    for (let trial = 0; trial < 300; trial++) {
      const m = setup(IntegerPoolModel, Array.from({ length: 4 }, () => BigInt(1 + random(100))));
      for (let step = 0; step < 30 && m.U > 0n; step++) {
        const id = random(4);
        const amount = m.unsold(id);
        const action = random(4);
        if (action === 0) m.forgoAll(id);
        else if (action === 1 && amount > 0n) m.forgo(id, 1n + BigInt(random(Number(amount))));
        else if (action === 2) m.withdraw(id);
        else if (m.hasScoutExposure()) m.reimburse("donor", 1n + BigInt(random(Number(m.U))));
        else assert.throws(() => m.reimburse("donor", 1n), /no scout exposure/);
        m.assertInvariants();
      }
      // Test closure both at full buyout and at partial reimbursement/release.
      if (trial % 2 === 0 && m.U > 0n && m.hasScoutExposure()) m.reimburse("donor", m.U);
      const F = [0, 1, 2, 3].reduce((sum, id) => sum + m.holder(id).forgoCount, 0n);
      for (const id of [2, 0, 3, 1]) m.withdraw(id);
      assert(m.owed * SCALE < (F + 4n) * SCALE + m.purchases * MAX_TOTAL);
      m.release();
      for (const id of [3, 1, "donor", 0, 2]) {
        m.redeem(id);
        m.withdraw(id);
        m.assertInvariants();
      }
      assert(m.pot < F + 4n);
      assert.equal(m.totalShares, 0n);
    }
  });

  it("bounds wallet-splitting losses without forgo and never rewards a split", function () {
    for (let bought = 1n; bought <= 20n; bought++) {
      const one = setup(IntegerPoolModel, [20n]);
      const split = setup(IntegerPoolModel, [3n, 7n, 10n]);
      one.reimburse("donor", bought);
      split.reimburse("donor", bought);
      const singleCash = one.withdraw(0);
      const splitCash = [0, 1, 2].reduce((sum, id) => sum + split.withdraw(id), 0n);
      assert(splitCash <= singleCash && singleCash - splitCash <= 3n);
    }
  });

  it("compares deterministic randomized histories, including forgo, claim/release, and payouts", function () {
    this.timeout(20000);
    let seed = 0x6a09e667;
    const random = n => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % n;
    };
    for (let trial = 0; trial < 300; trial++) {
      const amounts = Array.from({ length: 4 }, () => BigInt(1 + random(100)));
      const exact = setup(ExactPoolModel, amounts);
      const integer = setup(IntegerPoolModel, amounts);
      const trace = [];
      try {
        for (let step = 0; step < 35 && integer.U > 0n; step++) {
          const id = random(4);
          const available = [exact.unsold(id), integer.unsold(id)].reduce((a, b) => a < b ? a : b);
          let op;
          if (available > 0n && random(3) === 0) op = ["forgo", id, 1n + BigInt(random(Number(available)))];
          else if (random(3) === 0) op = ["withdraw", id];
          else op = ["reimburse", "donor", 1n + BigInt(random(Number(integer.U))), { requirePotOpen: integer.state === "open" }];
          trace.push(op);
          replay(exact, [op]);
          replay(integer, [op]);
          compare(exact, integer);
          if (step === 10 && trial % 2 === 0) {
            exact.claim();
            integer.claim();
          }
        }
        for (const m of [exact, integer]) {
          if (m.state === "open") m.release();
          for (const id of [3, 0, "donor", 2, 1]) {
            if (m.state === "released") m.redeem(id);
            m.withdraw(id);
            m.assertInvariants();
          }
        }
      } catch (error) {
        error.message += `; trial=${trial}; amounts=${amounts}; trace=${JSON.stringify(trace, (_, v) => typeof v === "bigint" ? String(v) : v)}`;
        throw error;
      }
    }
  });
});
