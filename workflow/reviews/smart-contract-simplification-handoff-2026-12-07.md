# Handoff: smart-contract simplification (in progress)

This implements the decisions in [smart-contract-simplification-2026-12-07.md](./smart-contract-simplification-2026-12-07.md). Read that first. Branch: `feature/gas-settlement-and-spend-waits`. Nothing is committed yet.

## Decisions (agreed with Adam)

1. **Reimbursement shares freeze at the first reimbursement.** Before any reimbursement, a scout can forgo part or all of their claim, which turns it into a plain donation. After the first reimbursement, forgoing reverts with `ReimbursementAlreadyStarted`.
2. **One-hop notes are stored literally.** Each note has `donor` and `delegate`, where zero means undelegated. There are no chain hashes and no `owners` or `chain` arrays in any call. Replacing a delegate keeps the same note id.
3. **Receipts stay whole.** Only cash notes (ERC-20) can split. Attempting to split a receipt reverts with `ReceiptsStayWhole`. Refunds, reimbursements, and redemptions come out as new cash notes that carry the receipt's donor, delegate, and spending rules.
4. **Legacy code is removed.** This covers `earnedLegacy`, accounting version 2, `isPool`, pool ids, and the `P` product. There are no users, so no compatibility is needed.

## Done (compiles; DelegatableNotes tests all pass)

- `hardhat/contracts/individual-projects/AssuranceContracts.sol` has been rewritten. The core formulas are:
  - `earned = floor(shares * totalReimbursed / totalScoutShares)`
  - withdrawable = earned − `reimbursementsWithdrawn`
  - `unreimbursedValue(shares) = floor(shares * (S − R) / S)`, which is what a scout redeems from a released pot.
  - Scout shares are never burned when redeemed. They are marked in `redeemedScoutShares` so that S stays fixed.
  - `reimburse(buyer, maximum, requirePotOpen)` no longer takes a pool id.
  - Renamed state: `pool1Balance` is now `reimburserBalance`, and `positions` is now `scoutShares`.
  - New views: `reimbursementEarnedBy(shares)`, `earnedReimbursement(holder)`, `unreimbursedValue(shares)`.
  - Removed: `P`, `owed`, `totalWithdrawable`, `unsold`, `unsoldSupply`, `totalShares`, `withdrawPool`, `PoolSettled`, `PoolInitialized`, `reimbursementAccountingVersion`, `InvalidPool`, `SCALE`.
  - Changed event signatures:
    - `PoolPurchased(buyer, amount, totalReimbursed)`
    - `PoolForgone(holder, amount, shares)`
    - `PoolWithdrawal(holder, to, amount)`
- `hardhat/contracts/delegation/DelegatableNotes.sol` has been rewritten, from 1652 lines down to about 1010, and from 24.2 KB down to 20.1 KB of bytecode.
  - Access is enforced by three helpers: `_requireDonor`, `_requireController` (the delegate if there is one, otherwise the donor), and `_requireDelegate`. There is also a public `controllerOf`.
  - `delegate(id, to, amount)` returns a single id. A partial amount is allowed only on cash notes.
  - `replaceDelegate(id, newDelegate, newDelay)` changes the delegate in place. There is no partial replacement.
  - `revoke(id)` can be called by the donor or the delegate. `revokeMany(ids)` takes only ids.
  - Events:
    - New: `NoteCreated(id, donor, delegate, amount, token, tokenType, tokenId)` and `NoteSplit(from, new, amount)`, which replaces `ChainSplit`, `NoteSplitSameChain`, and `NotePartiallyTakenBack`.
    - `NoteDelegated(id, delegate)` now also covers replacement, so `NoteDelegateReplaced` is gone.
  - `PurchaseShare` is now `{noteId, shares}`.
  - Per-receipt reimbursement is `market.reimbursementEarnedBy(contribution) − withdrawn`, exposed as `claimableReimbursement(id)`. Floors add up safely: the per-receipt amounts can never total more than the market credited.
  - `redeemPoolIntoNote` pays the unreimbursed principal plus any uncollected reimbursement, then closes the receipt.
  - Errors: `NotDonor`, `NotController`, `NotDelegate`, `NoteIsDelegated`, `NoteNotDelegated`, `ReceiptsStayWhole`. All chain errors are gone.
- `PoolNoteAccounting.sol` and `AssuranceReimbursement.sol` are deleted. They are replaced by `delegation/ReceiptMarketCalls.sol`, which holds storage-free delegatecall helpers plus the `IReimbursementMarket` interface.
- The tests in `hardhat/test/DelegatableNotes.*.test.js` have been updated and all pass. The one-off arg-stripping script is `tmp/strip-chain-args.mjs`; delete it when you're done.

## Done since the first handoff

- Full `npx hardhat test` passes (595). Frozen-share oracle replaced the integer candidate. Mid-stream forgo tests expect `ReimbursementAlreadyStarted`. Chain and depth regression tests are donor/controller checks.
- `sdk/src/subsystems/lazy-giving/pools.ts` folds the frozen-share events and no longer uses `POOL_SCALE`.
- Funding ABIs were regenerated (`npm run sync-abis` in `sdk/` and `indexer/`). The sync scripts no longer splice `LegacyAssuranceContractAbi` back in.

## Remaining, in order

1. **Lint.** Solhint warnings on the rewritten contracts were wrapped or disabled (`max-states-count`). Slither was run; new disables cover the revoke loop. Pre-existing project warnings remain.
2. **Off-chain consumers.** SDK folds, actions, decoders, indexer registration, and the forgo UI now use donor/delegate. Specs still describe the old chain hash in places below the banners.
3. **Docs.** ADRs 0030 and 0031 are indexed. `reimbursement-pools.md`, the delegation README, one-hop, partial-takeback, revocation, ui, glossary, and the composability refund bullets match donor/delegate and frozen shares. Older design notes (cross-chain notes, indexer fold-performance, aligning) still mention chain hashes as historical or future sketches.
4. **Wipe, redeploy, integration tests.** Done. Integration tests passed (108, 1 pending) against a fresh `/tmp/commonality-it` deploy. Local data was wiped and `./scripts/services.sh --start` came up on the new contracts. Indexer registration no longer asks for removed events (`PoolInitialized`, `PoolSettled`, `RetroactiveDonationReceived`, `ReimbursementWithdrawn`, `ReimbursementForgone`). Note folds fetch `NoteDelegated`. The pool integration test expects frozen shares and a revert on forgo after the first repayment.

## Previously remaining

2. **Off-chain consumers.** ABIs, the pool fold, and `donateRetroactive` (always `reimburse(buyer, amount, requirePotOpen)`) are current. These still need logic changes:
   - `sdk/src/subsystems/delegation/*`: the folds, actions, events, queries, types, and scoped notes all use chains today. Switch them to donor and delegate.
   - `sdk/src/utils/event-decoders/delegation.ts`, `chain-reads.ts`, `eventCacheClient.ts`, `indexer/src/indexing/rawEventRegistrations.ts`.
   - UI: `ui/src/delegation/pages/{MyNotesPage,NoteDetailPage}.tsx`, `ui/src/lazy-giving/components/ReimbursementSection.tsx`. Forgo is only possible before the first reimbursement, so the UI should hide or explain it after that.
   - `integration-tests/src/lazyGiving/reimbursement-pools.test.ts`, `fake-data-generation`, `mcp`.
   - Find stragglers with: `grep -rlE "chainHash|owners|PoolSettled|forgo|replaceDelegate|ChainSplit|reimbursementAccountingVersion"`.
3. **Docs and decisions.**
   - Add new ADRs in `specs/decisions/`: (a) shares freeze at the first reimbursement, which supersedes 0026 and amends 0013, 0025, and 0027; (b) notes store donor and delegate, keep one id across replacement, and receipts stay whole, which amends 0016.
   - Update these specs: `specs/tech/subsystems/lazyGiving/reimbursement-pools.md`, `specs/tech/subsystems/delegation/{one-hop,partial-takeback,revocation,README,ui}.md`, `specs/glossary.md`.
4. Wipe local data (`./scripts/data.sh --wipe`), redeploy, and run the integration tests.

## Notes and open points

- If a reimburser pays during the open window and the pot is later released, the reimburser is repaid from the pot. Scouts keep what they earned. The backing argument is: pot = S + D ≥ (S − R) + R + D. Rounding dust stays in the contract with no sweep; decide whether that is acceptable.
- `redeemPoolIntoNote` leaves the receipt ERC-1155 tokens in DelegatableNotes custody. The old code did the same.
- Out of scope for this work: gas sponsorship and paymaster versions, factories, and `BeneficiaryRegistry`. Per the review, those come later.
