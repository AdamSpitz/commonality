import assert from "node:assert/strict";

export const SCALE = 10n ** 76n;
export const MAX_TOTAL = 2n ** 96n;
export const ceilDiv = (a, b) => (a + b - 1n) / b;

function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

// Arbitrary precision, reduced fractions. No Number conversions in accounting.
export class Rational {
  constructor(n, d = 1n) {
    assert(d > 0n);
    const g = gcd(n < 0n ? -n : n, d);
    this.n = n / g;
    this.d = d / g;
  }
  add(b) { return new Rational(this.n * b.d + b.n * this.d, this.d * b.d); }
  sub(b) { return new Rational(this.n * b.d - b.n * this.d, this.d * b.d); }
  mul(b) { return new Rational(this.n * b.n, this.d * b.d); }
  floor() { assert(this.n >= 0n); return this.n / this.d; }
  lte(b) { return this.n * b.d <= b.n * this.d; }
}

const q = n => new Rational(n);
const positive = amount => assert(typeof amount === "bigint" && amount > 0n, "positive integer amount required");

/** Shared money/lifecycle harness, not a contract or an authorization simulator.
 * Calls name the rights owner (the purchase's buyer), not the sponsoring payer.
 * The eager oracle and lazy candidate below implement accounting independently.
 */
class PoolBook {
  constructor() {
    this.holders = new Map();
    this.state = "open";
    this.success = false;
    this.pot = 0n;
    this.cash = 0n;
    this.totalPaid = 0n;
    this.allocated = 0n;
    this.U = 0n;
    this.owed = 0n;
    this.totalWithdrawable = 0n;
    this.purchases = 0n;
    this.recipientPaid = 0n;
  }

  holder(id) {
    if (!this.holders.has(id)) this.holders.set(id, {
      shares: 0n, checkpoint: SCALE, remainder: 0n,
      remaining: q(0n), sold: q(0n),
      principal: 0n, donated: 0n, pool1: 0n, pool1Principal: 0n, forgoCount: 0n,
      credited: 0n, withdrawable: 0n, withdrawn: 0n,
      redeemed: 0n, refunded: 0n,
    });
    return this.holders.get(id);
  }

  receive(amount) {
    positive(amount);
    assert(this.totalPaid + amount <= MAX_TOTAL, "MAX_TOTAL");
    this.totalPaid += amount;
    this.cash += amount;
  }

  scout(id, amount) {
    assert(this.state === "open" && !this.success, "scouting closed");
    this.receive(amount);
    const h = this.holder(id);
    h.principal += amount;
    this.addScout(h, amount);
    this.pot += amount;
    this.U += amount;
  }

  donate(id, amount) {
    assert(this.state === "open", "donations closed");
    this.receive(amount);
    const h = this.holder(id);
    h.principal += amount;
    h.donated += amount;
    this.pot += amount;
  }

  noteSuccess() {
    assert(this.state === "open", "project closed");
    this.success = true;
  }

  reimburse(id, maximum, { requirePotOpen = true } = {}) {
    positive(maximum);
    assert(this.success && ["open", "claimed"].includes(this.state) && this.U > 0n, "reimbursement closed");
    assert(!requirePotOpen || this.state === "open", "pot already claimed");
    assert(this.hasScoutExposure(), "no scout exposure");
    const amount = maximum < this.U ? maximum : this.U;
    this.receive(amount);
    this.purchase(amount);
    this.U -= amount;
    this.allocated += amount;
    this.owed += amount;
    this.purchases += 1n;
    this.holder(id).pool1 += amount;
    this.holder(id).pool1Principal += amount;
    return amount;
  }

  settle(id) {
    const h = this.holder(id);
    const credit = this.pending(h);
    assert(credit >= 0n && credit <= this.owed, "unfunded credit");
    this.checkpoint(h);
    h.credited += credit;
    h.withdrawable += credit;
    this.owed -= credit;
    this.totalWithdrawable += credit;
    return credit;
  }

  forgo(id, amount) {
    positive(amount);
    assert(["open", "claimed"].includes(this.state), "forgo closed");
    const h = this.holder(id);
    assert(amount <= this.unsold(id), "forgo exceeds unsold");
    this.settle(id);
    this.removeUnsold(h, amount);
    h.forgoCount += 1n;
    h.donated += amount;
    this.U -= amount;
  }

  forgoAll(id) {
    assert(["open", "claimed"].includes(this.state), "forgo closed");
    const h = this.holder(id);
    this.settle(id);
    const amount = this.unsold(id);
    const hasExposure = this.hasExposure(h);
    this.burn(h);
    if (hasExposure) h.forgoCount += 1n;
    h.donated += amount;
    this.U -= amount;
    return amount;
  }

  withdraw(id) {
    this.settle(id);
    const h = this.holder(id);
    const amount = h.withdrawable;
    h.withdrawable = 0n;
    h.withdrawn += amount;
    this.totalWithdrawable -= amount;
    this.cash -= amount;
    return amount;
  }

  claim() {
    assert(this.success && this.state === "open", "claim closed");
    this.state = "claimed";
    this.recipientPaid = this.pot;
    this.cash -= this.pot;
    this.pot = 0n;
    return this.recipientPaid;
  }

  release() {
    assert(this.success && this.state === "open", "release closed");
    this.state = "released";
  }

  redeem(id) {
    assert(this.state === "released", "redemption closed");
    this.settle(id);
    const h = this.holder(id);
    const amount = this.unsold(id) + h.donated + h.pool1;
    // Deliberately strict: a cap binding would hide a model insolvency.
    assert(amount <= this.pot, "release cap would bind");
    this.burn(h);
    h.donated = 0n;
    h.pool1 = 0n;
    h.redeemed += amount;
    this.pot -= amount;
    this.cash -= amount;
    return amount;
  }

  fail() {
    assert(!this.success && this.state === "open", "failure blocked");
    this.state = "failed";
  }

  // Aggregate receipt-value harness; ERC-1155 ids/transfer authorization are not modeled.
  refund(id, amount) {
    positive(amount);
    assert(this.state === "failed", "refund closed");
    const h = this.holder(id);
    assert(amount <= this.unsold(id) + h.donated, "refund exceeds principal");
    this.settle(id);
    const scout = amount < this.unsold(id) ? amount : this.unsold(id);
    this.removeUnsold(h, scout);
    h.donated -= amount - scout;
    h.refunded += amount;
    this.U -= scout;
    this.pot -= amount;
    this.cash -= amount;
    return amount;
  }

  assertInvariants() {
    let credited = 0n, withdrawable = 0n, pending = 0n;
    let potRights = 0n, holderOut = 0n;
    for (const [id, h] of this.holders) {
      credited += h.credited;
      withdrawable += h.withdrawable;
      pending += this.pending(h);
      potRights += this.unsold(id) + h.donated + h.pool1;
      holderOut += h.withdrawn + h.redeemed + h.refunded;
      assert.equal(h.credited, h.withdrawn + h.withdrawable);
      assert(h.withdrawn + h.redeemed + h.refunded <= h.principal + h.pool1Principal);
    }
    assert.equal(this.totalWithdrawable, withdrawable);
    assert.equal(this.allocated, this.owed + credited);
    assert(pending <= this.owed, "pending liabilities exceed owed");
    assert.equal(this.cash, this.pot + this.owed + this.totalWithdrawable);
    assert.equal(this.totalPaid, this.cash + holderOut + this.recipientPaid);
    if (["open", "released", "failed"].includes(this.state)) assert(potRights <= this.pot);
  }

}

/** Economic oracle: eagerly sell exact fractions of every holder's remaining
 * principal. Forgo removes exactly the named amount, never rounded shares.
 * Iteration/unbounded rationals are intentional and cannot be ported on-chain.
 */
export class ExactPoolModel extends PoolBook {
  hasScoutExposure() { return [...this.holders.values()].some(h => this.hasExposure(h)); }
  hasExposure(h) { return h.remaining.n > 0n; }
  addScout(h, amount) { h.remaining = h.remaining.add(q(amount)); }
  unsold(id) { return this.holder(id).remaining.floor(); }
  pending(h) { return h.sold.floor() - h.credited; }
  checkpoint() {}
  removeUnsold(h, amount) { h.remaining = h.remaining.sub(q(amount)); }
  burn(h) { h.remaining = q(0n); }
  purchase(amount) {
    const fraction = new Rational(amount, this.U);
    for (const h of this.holders.values()) {
      const sold = h.remaining.mul(fraction);
      h.remaining = h.remaining.sub(sold);
      h.sold = h.sold.add(sold);
    }
  }
}

/** Proposed bounded-integer accounting. Each operation touches just its named
 * holder; assertInvariants is the only holder walk. BigInt products here stand
 * for Solidity mulDiv + mulmod, not unchecked uint256 multiplication.
 */
export class IntegerPoolModel extends PoolBook {
  constructor() { super(); this.P = SCALE; this.totalShares = 0n; }
  hasScoutExposure() { return this.totalShares > 0n && this.P > 0n; }
  hasExposure(h) { return h.shares > 0n && this.P > 0n; }
  addScout(h, amount) { h.shares += amount; this.totalShares += amount; }
  unsold(id) { return this.holder(id).shares * this.P / SCALE; }
  numerator(h) { return h.remainder + h.shares * (h.checkpoint - this.P); }
  pending(h) { return this.numerator(h) / SCALE; }
  checkpoint(h) {
    h.remainder = this.numerator(h) % SCALE;
    h.checkpoint = this.P;
  }
  removeUnsold(h, amount) {
    if (amount > 0n) {
      const removed = ceilDiv(amount * SCALE, this.P);
      h.shares -= removed;
      this.totalShares -= removed;
    }
    // Keep the fractional sale remainder: resetting it or a floored debt loses history.
  }
  burn(h) { this.totalShares -= h.shares; h.shares = 0n; h.checkpoint = this.P; }
  purchase(amount) {
    this.P = amount === this.U ? 0n : ceilDiv(this.P * (this.U - amount), this.U);
  }
  assertInvariants() {
    super.assertInvariants();
    let totalShares = 0n, earnedNumerator = 0n;
    for (const h of this.holders.values()) {
      assert(h.shares >= 0n && h.remainder >= 0n && h.remainder < SCALE);
      assert(h.checkpoint >= this.P && h.checkpoint <= SCALE);
      totalShares += h.shares;
      earnedNumerator += h.credited * SCALE + this.numerator(h);
    }
    assert(earnedNumerator <= this.allocated * SCALE, "fractional earnings exceed purchases");
    assert.equal(this.totalShares, totalShares);
    if (["open", "claimed"].includes(this.state)) {
      assert(totalShares * this.P < (this.U + 1n) * SCALE);
      if (this.U > 0n) assert(this.P * MAX_TOTAL >= SCALE);
    }
  }
}
