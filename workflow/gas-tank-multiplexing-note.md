# Gas tanks: is the shared-pot design worth it?

Status: notes for outside review. Not a decision. Not a spec.

Written so another model can disagree without the chat that produced it. If you have this repo, the living spec is `specs/tech/sponsored-gas.md` and the decision records are `specs/decisions/0001-custom-onchain-paymaster.md` and `specs/decisions/0032-sponsored-gas-postop-buffer.md`. The contracts are under `hardhat/contracts/sponsored-gas/`.

## What we are building

Commonality is a crowdfunding / public-goods system on Base. A person with no ETH must be able to contribute to a project, refund, or sign support for a statement, without a gas prompt. Crypto-native users pay their own gas.

Sponsorship is an ERC-4337 paymaster. The market and belief contracts do not know gas was sponsored. Wallets that can attach an ERC-7677 paymaster URL get sponsorship. Others do not.

We do not want Commonality to fund the gas, and we do not want the operator to choose which projects or statements get subsidized. Anyone may deposit ETH for a specific budget:

- a **deployer tank**, used by projects that deployer enrolled
- a **statement tank**, used only for support-signatures on statements that sponsor enrolled

A deposit for one budget must not pay for another budget. Refunds of unused gas must not let one sponsor's operation drain another sponsor.

## What we built

One vault per tank type holds an internal ledger (`tankBalance[sponsor]`, `totalTankBalance`). The vault is not itself the paymaster. Paymaster "faces" (one per EntryPoint version: v0.6 for Base Account, v0.7 for tests / Kernel) sit in front of the same pot. Funding tops each face's EntryPoint deposit up to a floor. Validation debits the sponsor for the quoted maximum. `postOp` refunds the unused part, minus a fixed buffer, because the EntryPoint charges more gas after `postOp` (and v0.7 adds a penalty on unused execution gas). The buffer is there so the shared deposit cannot leak across sponsors. Surplus from overcharge is owner-withdrawable, and only above `totalTankBalance`. An invariant test checks that custody always covers the sum of sponsor balances.

That settlement stack is most of the complexity: quote ledger, face-deposit floors, two EntryPoint versions, post-op buffer, surplus withdrawal, and the invariant that makes the shared pot safe.

Policy on top of that is separate, and would exist in any design: which calls are allowed, calldata decoding for the account's execute format, statement enrollment, per-wallet caps, minimum contribution size.

## The claim

The product idea is sound. The shared EntryPoint deposit is not required by the product, and it is the unusual part.

ERC-4337 already multiplexes sponsorship by paymaster address: one deposit per address. Teams that want "one sponsorship service, many internal budgets" usually do one of these:

1. **One verifying paymaster, many budgets off-chain.** Alchemy Gas Manager, Pimlico sponsorship policies, Stackup, and the eth-infinitism verifying paymaster. One contract, one deposit. A server decides which internal budget a UserOp draws from. ERC-7677 is the front door. This is the common multiplexer. It cannot do trustless on-chain funding by arbitrary people. We rejected it for that reason, and because it puts the operator in the seat of whose ETH pays for what.

2. **One paymaster address per budget.** A factory deploys a clone. That clone's EntryPoint deposit is the tank. No shared ledger, no cross-sponsor leak, no post-op buffer, no owner-withdrawable surplus. The HTTP paymaster URL can still look like one service: it looks up the statement or project and returns that clone's address. The chain holds the balances apart.

OpenGSN's RelayHub is the older shared-ledger cousin (one hub, many deposited recipients). It could charge exact gas because the hub saw the whole transaction. EntryPoint cannot. `postOp`'s `actualGasCost` is not the final charge. That gap is why the buffer exists.

We do not know of a widely used 4337 paymaster that keeps many stranger-funded on-chain balances behind one EntryPoint deposit and settles them with no trusted operator. If that exists, we want the reference.

## What still has to exist even if we drop the shared pot

- A rule for which calls may be sponsored (contribute, approve, refund, support-sign — not disbelief, not arbitrary calls).
- A way to know which budget a call draws from (project enrollment, statement enrollment).
- Some spam backstop. A signature does not move USDC, so a statement tank can be drained by repeated support signatures or Sybil wallets. A per-wallet cap is one answer. It is not a full answer.
- Account calldata decoding, unless we stop trying to sponsor every wallet family with one decoder. Today the paymaster has to understand the account's execute format. Base Account and Kernel differ. That cost is real and independent of how balances are stored.
- Two EntryPoint versions, if we still need Base Account (v0.6) and another account family (v0.7). Clones would still need a face per version, or we would drop one version.

## What the shared pot adds, and what it costs

It adds one address to fund and one address to watch, and a single surplus the owner can sweep. It also forces:

- reserving the quoted max at validation, then refunding in `postOp`
- a buffer so the post-`postOp` charge cannot be taken from another sponsor
- a face-deposit floor so validation has a deposit before it runs
- an owner withdraw path for the overcharge surplus
- an invariant test that is one of the harder things in the contract suite

At Base fee levels the buffer is well under a cent per operation. The cost is code and audit surface, not user-facing price.

A clone per sponsor replaces that with more addresses, a factory, and "which paymaster do I attach?" routing in the paymaster URL. Funding becomes a deposit to that clone (or a thin `fundTank` that forwards). A failed `postOp` can only empty that clone's own deposit. There is no cross-sponsor conservation law to prove.

## What we are not asking

We are not asking whether gas sponsorship is worth having. Card users have no ETH, including for refunds. On Base the problem is possession, not price.

We are not asking to switch to an operator-run off-chain ledger. That is smaller, and it is the wrong trust model for this product.

## Questions for a reviewer

1. Is "clone per sponsor, URL multiplexes" actually simpler once you count factory, deposit UX, v0.6 and v0.7, and account decoding? Or does the shared pot stay simpler past some number of sponsors?
2. Is there a known 4337 design that does trustless multi-sponsor balances on one EntryPoint deposit without this settlement machinery?
3. Is the owner-withdrawable surplus a meaningful custody / operator-conduct problem, or is it dust?
4. Would you drop one EntryPoint version instead of redesigning the pot? Which one, given Base Account is on v0.6?
5. Is per-wallet capping worth keeping if the pot is split into clones, or is "the sponsor's deposit is the cap" enough?

## Reviewer response (Claude, 2026-12-09)

Short version: the diagnosis is right, but a separate paymaster contract per sponsor is not the simplification to make. A simpler fix keeps one paymaster contract.

### Why one paymaster per sponsor hurts

1. **Every paymaster needs its own stake.** Under the bundler rules (ERC-7562), a paymaster that returns a `postOp` context, or that reads its own storage during validation, must be staked with the EntryPoint. Our paymasters do both (enrollment, wallet caps, allowed wallet code hashes), which is why `PaymasterV06Stake.sol` exists. With one paymaster per sponsor, each sponsor must lock a stake with an unstake delay before anything is sponsored. That breaks "anyone can chip in a few cents", and someone (the operator, or every sponsor) must own and withdraw each stake. The workaround (immutable clone args, state keyed only by the sending wallet, no refund) means one paymaster per statement or project rather than per sponsor, with enrollment fixed at creation. That is a much bigger redesign.
2. **The hard parts stay.** Call allowlists, account calldata decoding, enrollment and spam caps all remain. Then add a factory, "which paymaster?" routing, and a deposit per paymaster per EntryPoint version.

Caveat: the stake rules above are from memory of ERC-7562. Check them against the current spec before deciding.

### Recommended instead

This builds on `workflow/reviews/smart-contract-simplification-2026-12-08.md`, item 3.

1. **Keep only EntryPoint v0.6 and drop v0.7.** Base Account is v0.6. As far as we can find, only tests use v0.7, and they can run against a v0.6 EntryPoint. (The 12-08 review suggested the reverse, which would drop Base Account.) This removes the 2×2 split of tank types and versions, the per-face deposit floors and the rebalancing.
2. **Merge vault and paymaster into one contract with one deposit.** Funding becomes `entryPoint.depositTo(this)` plus `tankBalance[sponsor] += msg.value`. The solvency check becomes "the sum of balances is at most the deposit".
3. **Consider charging the quoted maximum with no refund.** With no `postOp`, the sponsor is always charged at least the real cost, so one sponsor can never be charged for another sponsor's operation. That removes the post-op buffer (ADR 0032), the quote ledger and the hard invariant test. The cost is overpaying perhaps 2–5× the real gas, still fractions of a cent on Base. If that is unacceptable, keep refunds but carry `(sponsor, maxCost)` in the context instead of a stored quote.
4. **Write one generic tank with two small policy contracts** (projects, statements) that answer "is this call allowed?". This removes the roughly 70% duplication between the two tanks.

### Answers to the questions

1. Not simpler. The main reason is the per-paymaster stake, not the number of sponsors.
2. We know of no standard trustless design. The simple answer is to charge the maximum and not refund.
3. It is dust, but it is an operator-conduct question. With no refunds it grows to a few times the real gas. Make it unwithdrawable, or let only a sponsor sweep it back into their own tank, and the owner withdraw path goes away.
4. Drop v0.7.
5. Keep the per-wallet cap for statement tanks, where a signature costs the signer nothing. It matters less for project tanks: the minimum contribution and the payment-token balance check already make abuse cost real money.

## Follow-up review

**Deferred.** This records the trade-offs for future review. The existing sponsorship design and wallet coverage stay in place.

Base can run multiple EntryPoint versions side by side. EntryPoint v0.7 is already deployed on Base, and the published Coinbase Smart Wallet implementation explicitly uses the v0.6 address. Moving those wallets to a newer EntryPoint would take a compatible wallet implementation and a migration path for existing accounts. Base has also announced native account abstraction, a separate path that brings sponsorship into the chain's transaction system and offers existing ERC-4337 accounts a one-time upgrade. We have yet to verify its adoption in the live Base Account flow Commonality uses. [Coinbase Smart Wallet source](https://github.com/coinbase/smart-wallet/blob/main/src/CoinbaseSmartWallet.sol), [v0.7 on BaseScan](https://basescan.org/address/0x0000000071727De22E5E9d8BAf0edAc6f37da032), [Base's native account abstraction announcement](https://www.base.org/blog/native-account-abstraction)

If we revisit version support, first check which EntryPoint the actual Base Account and Kernel flows use, including with existing accounts. The living spec names Kernel alongside tests as a v0.7 consumer. Keep both versions if both serve wallets we intend to support. If only one version serves those wallets, one deposit per tank type would remove the need to rebalance across versions and reduce the contract code to audit. Sponsors and wallet users would see little difference as long as their wallet coverage stays the same. [Sponsored gas spec](../specs/tech/sponsored-gas.md)

The shared pot remains a reasonable choice. With today's validation, each clone would require its own stake under the canonical bundler rules. Someone other than the sponsor could supply it, so small contributions would still be possible, but each budget would add a stake to fund and manage. Clones would be more compelling if separate EntryPoint deposits for every sponsor became a requirement. [ERC-7562, rules STO-031 and EREP-050](https://eips.ethereum.org/EIPS/eip-7562)

Keep buffered refunds as the baseline. Charging the quoted maximum reduces how many actions a sponsor's deposit buys, even if each operation costs very little. The 2–5× estimate needs measurement, and leaving the excess in the shared deposit without crediting it to a tank still reduces the sponsor's spending power. Carrying the sponsor and quote in the `postOp` context could simplify refunds, provided the design also accounts for the funds that the current ledger reserves against owner withdrawals. Keep the test that checks whether deposits cover sponsor balances. [Quote settlement code](../hardhat/contracts/sponsored-gas/GasQuoteSettlement.sol)

Keep per-wallet caps for statement tanks. The deposit limits total spending, while a wallet cap limits what one wallet can consume. Assess project contributions and refunds separately before relaxing project caps, since the minimum contribution only applies to purchases.
