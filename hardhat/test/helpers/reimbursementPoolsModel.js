import assert from "node:assert/strict";

export const MAX_TOTAL = 2n ** 96n;

function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** Reduced fractions. Used only to check that integer floors never exceed the exact share. */
export class Rational {
  constructor(n, d = 1n) {
    assert(d > 0n);
    const g = gcd(n < 0n ? -n : n, d);
    this.n = n / g;
    this.d = d / g;
  }
  mul(b) { return new Rational(this.n * b.n, this.d * b.d); }
  floor() { assert(this.n >= 0n); return this.n / this.d; }
  lte(b) { return this.n * b.d <= b.n * this.d; }
}

const positive = amount => assert(typeof amount === "bigint" && amount > 0n, "positive integer amount required");

/**
 * Oracle for frozen-share reimbursement. Shares change only before the first
 * reimbursement (scout, forgo, failure refund). After that,
 * earned = floor(shares * totalReimbursed / totalScoutShares).
 */
export class ExactPoolModel {
  constructor() {
    this.holders = new Map();
    this.state = "open";
    this.success = false;
    this.pot = 0n;
    this.cash = 0n;
    this.totalPaid = 0n;
    this.totalScoutShares = 0n;
    this.totalReimbursed = 0n;
    this.reimburserStillHeld = 0n;
    this.donatedSupply = 0n;
    this.recipientPaid = 0n;
    this.refunded = 0n;
    this.redeemedOut = 0n;
  }

  holder(id) {
    if (!this.holders.has(id)) this.holders.set(id, {
      shares: 0n, redeemed: 0n, withdrawn: 0n,
      donated: 0n, reimburser: 0n, principal: 0n,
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
    assert(this.state === "open" && !this.success && this.totalReimbursed === 0n, "scouting closed");
    this.receive(amount);
    const h = this.holder(id);
    h.principal += amount;
    h.shares += amount;
    this.totalScoutShares += amount;
    this.pot += amount;
  }

  donate(id, amount) {
    assert(this.state === "open", "donations closed");
    this.receive(amount);
    this.holder(id).donated += amount;
    this.donatedSupply += amount;
    this.pot += amount;
  }

  noteSuccess() {
    assert(this.state === "open", "project closed");
    this.success = true;
  }

  reimburse(id, maximum, { requirePotOpen = true } = {}) {
    positive(maximum);
    assert(this.success && ["open", "claimed"].includes(this.state), "reimbursement closed");
    assert(!requirePotOpen || this.state === "open", "pot already claimed");
    const remaining = this.totalScoutShares - this.totalReimbursed;
    assert(remaining > 0n, "no reimbursement available");
    const amount = maximum < remaining ? maximum : remaining;
    this.receive(amount);
    this.totalReimbursed += amount;
    this.reimburserStillHeld += amount;
    this.holder(id).reimburser += amount;
    return amount;
  }

  earned(shares) {
    return this.totalScoutShares === 0n ? 0n : shares * this.totalReimbursed / this.totalScoutShares;
  }

  unreimbursed(shares) {
    return this.totalScoutShares === 0n ? 0n : shares * (this.totalScoutShares - this.totalReimbursed) / this.totalScoutShares;
  }

  exactEarned(shares) {
    return this.totalScoutShares === 0n
      ? new Rational(0n)
      : new Rational(shares * this.totalReimbursed, this.totalScoutShares);
  }

  withdrawable(id) {
    const h = this.holder(id);
    return this.earned(h.shares) - h.withdrawn;
  }

  forgo(id, amount) {
    positive(amount);
    assert(["open", "claimed"].includes(this.state), "forgo closed");
    assert(this.totalReimbursed === 0n, "reimbursement already started");
    const h = this.holder(id);
    assert(amount <= h.shares, "forgo exceeds shares");
    h.shares -= amount;
    this.totalScoutShares -= amount;
    h.donated += amount;
    this.donatedSupply += amount;
  }

  forgoAll(id) {
    const shares = this.holder(id).shares;
    if (shares === 0n) return 0n;
    this.forgo(id, shares);
    return shares;
  }

  withdraw(id) {
    const h = this.holder(id);
    const amount = this.withdrawable(id);
    h.withdrawn += amount;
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
    const h = this.holder(id);
    const shares = h.shares - h.redeemed;
    const amount = this.unreimbursed(shares) + h.donated + h.reimburser;
    assert(amount <= this.pot, "release cap would bind");
    h.redeemed = h.shares;
    this.donatedSupply -= h.donated;
    this.reimburserStillHeld -= h.reimburser;
    h.donated = 0n;
    h.reimburser = 0n;
    this.pot -= amount;
    this.cash -= amount;
    this.redeemedOut += amount;
    return amount;
  }

  fail() {
    assert(!this.success && this.state === "open", "failure blocked");
    this.state = "failed";
  }

  refund(id, amount) {
    positive(amount);
    assert(this.state === "failed", "refund closed");
    assert(this.totalReimbursed === 0n, "reimbursement and failure are exclusive");
    const h = this.holder(id);
    assert(amount <= h.shares + h.donated, "refund exceeds principal");
    const scout = amount < h.shares ? amount : h.shares;
    h.shares -= scout;
    this.totalScoutShares -= scout;
    h.donated -= amount - scout;
    this.donatedSupply -= amount - scout;
    this.refunded += amount;
    this.pot -= amount;
    this.cash -= amount;
    return amount;
  }

  assertInvariants() {
    let withdrawn = 0n, earned = 0n, potRights = 0n, reimburser = 0n;
    for (const h of this.holders.values()) {
      const exact = this.exactEarned(h.shares);
      assert.equal(this.earned(h.shares), exact.floor());
      assert(new Rational(this.earned(h.shares)).lte(exact));
      earned += this.earned(h.shares);
      withdrawn += h.withdrawn;
      reimburser += h.reimburser;
      potRights += this.unreimbursed(h.shares - h.redeemed) + h.donated + h.reimburser;
      assert(h.withdrawn <= this.earned(h.shares));
    }
    assert.equal(reimburser, this.reimburserStillHeld);
    assert(earned <= this.totalReimbursed, "floors over-promise reimbursement");
    // Reimbursers are repaid from the pot; scouts withdraw the same R from the payment itself.
    assert.equal(this.cash, this.pot + this.totalReimbursed - withdrawn);
    assert.equal(this.totalPaid, this.cash + withdrawn + this.recipientPaid + this.refunded + this.redeemedOut);
    if (this.state !== "claimed") assert(potRights <= this.pot, "pot rights exceed pot");
  }
}
