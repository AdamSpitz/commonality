# Me

Please take a look at our various smart contracts. IIRC, most of them are pretty straightforward (so I'm not too worried about their correctness), but a few are hairier. Tell me which ones are hairier, and then I want to talk them through and see if we can come up with ways to simplify them. That is, I don't just want them to be correct, I want them to be *obviously* correct. (If possible, while still maintaining the functionality we need. I'm not averse to modifying the functionality for the sake of simplicity as long as the result still basically accomplishes what we want these contracts to accomplish in terms of the needs of the overall product. But if the product actually requires them to be complex in some annoying way, then so be it.) Form some opinions and tell me what they are and then we'll talk.

# Opus

I'd group the contracts into roughly 4 hairy clusters plus a long tail of simple ones. I read all of the large contracts and the money paths in full, and only skimmed function lists for `BeneficiaryRegistry`, `RecurringPledges`, `ContentRegistry` and the conditions. So the rankings are firm and the details are less so.

## Simple (not worth discussing)
`Beliefs`, `Implications`, `StatementImages`, `NoteIntent`, `PublishedData`, `TrustRegistry`, `AccountAssertions`, `SuggestedNames`, `NudgePublications`, the ERC20/ERC1155 utility tokens, `PaymentTokenRegistry`, `GasTankFunder`, and `BeneficiaryEscrow`. Each one either records events and mappings or does a single job. They're fine.

## The hairy ones, worst first

### 1. `MultiERC1155AssuranceContract` (with `AssuranceContract` and `ERC1155PrimaryMarket`)
This is where the real money lives, and the hard part is reasoning about its state. Several overlapping state machines describe "where is this project in its life":
- On the condition side: `_conditionSet`, `_successLocked`, `_conditionLockable`, and a live `condition.hasSucceeded()`/`hasFailed()` check.
- On the pool side: `succeededAt`, `failureRecorded`, `acceptanceClosed`, and `potState` (Open/Claimed/Released).
- `effectivePotState()`, which can be Released because time has passed even when the stored state says Open.

It also keeps three counters of money in (`_totalReceivedValue`, `totalPaid`, `pot`) and six balance ledgers per address (scout shares, redeemed scout shares, withdrawn reimbursements, reimburser balance, donated balance, plus the receipts themselves). Behaviour is spread across three inheritance layers through abstract hooks. There are also duplicate entry points: `claim`/`withdraw`, `redeemPools`/`reclaimUnclaimedShare`, and `reimbursableAmount`/`withdrawableReimbursements`.

**My opinion:**
- Replace all of those flags with one explicit lifecycle enum: `Funding → Succeeded → {Claimed | Released}` or `Funding → Failed`. A single `_sync()` would do every lazy transition (condition result, claim-window expiry), and every external function would call it first and then switch on the stage.
- Flatten the inheritance into one contract and delete the aliases.
- The bigger question is about the product: is the scout/reimburser/forgo machinery worth what it costs here? Decisions 0025–0030 show it has been through many rounds of fixes, which suggests it's hard to get right. I'd like to talk through what it must do.

### 2. `DelegatableNotes` (with `ReceiptMarketCalls` and `SpendRouteVerifier`)
The basic note (donor, delegate, revoke, reclaim) is clean. Layered on top is a large policy system:
- a standing delay and a shorter "unsuspicious" delay
- a fine-list of beneficiaries that qualify for the shorter delay
- flaggers, and a strict mode in which a flag pauses the spend
- a policy snapshot taken at schedule time (`pendingPolicies`), which some setters update and others deliberately don't
- a `scheduledExecution` flag that bypasses checks during execution
- `executeScheduledSpend`, which sometimes returns without reverting so that a deadline change persists

On top of that, receipt notes carry their own reimbursement-claim records. The contract is big enough that it hit the 24 KB size limit (EIP-170). The workarounds are a delegatecall helper, plus a verifier that calls back into `msg.sender` to read the factory list. Both are signs the contract is doing too much.

**My opinion:** this is the best candidate for simplifying by cutting features. One delay for every delegate spend, during which the donor can cancel, gives most of the protection with maybe a fifth of the state. Drop the unsuspicious tier, the fine-list, the flaggers, strict mode and the snapshotting, unless there's a concrete product need I'm missing. With that gone, the size workarounds probably go too.

### 3. Sponsored gas: 2 tanks × 2 EntryPoint versions, plus 3 libraries
The parts are `DeployerGasTank` and `StatementGasTank`, a v0.6 and a v0.7 paymaster for each, `GasQuoteSettlement`, `GasTankEntryPointDeposits` and `SponsoredGasFees`. Much of the complexity is self-inflicted:
- **The two tanks are about 70% copy-paste:** funding, wallet caps, faces, deposit floors, surplus withdrawal and settlement. Only "which calls are allowed" really differs.
- **The vault/face split forces float management:** spreading a deposit floor across faces in proportion, pulling deposits down, rebalancing, computing surplus. That machinery exists only because ETH sits in the vault while the EntryPoint wants it deposited per paymaster.
- **The quote ledger is unnecessary.** The EntryPoint hands back the paymaster's context unchanged, and only our paymaster can settle. So the context can simply carry `(sponsor, maxCost)`, and the stored `Quote` mapping can go.

**My opinion:** support only v0.7 if the product allows it, and merge the vault and paymaster into one contract. Then the state is per-sponsor balances plus a single EntryPoint deposit, and the solvency check is just "the sum of balances is at most the deposit". Write one generic tank and give it a small policy contract (for deployer projects or for statements) that answers "is this call allowed?". The call-decoding rules (refund checks, approval pairing) are fiddly by nature, but they would then sit in an isolated policy contract.

### 4. Creation factories (`ProjectFactory`, `CreatorAssuranceContractFactory` and their sub-factories)
The money logic here is less risky, but there's a lot of surface area:
- `ProjectFactory` has five near-duplicate `create*` functions.
- There are about 5 assurance-contract variants (Multi, Beneficiary, FixedController, ClaimTicket, Creator) and about 4 condition wrappers.
- Helper deployers exist only to stay under the 24 KB limit.
- A second, parallel factory stack exists for content funding.

Some oddities:
- For an unverified beneficiary, the recipient is set to the factory itself (`address(this)`).
- `PremintingERC1155` and its clone use different transfer-permission rules in `_update`.
- There's an unused-looking non-clone `createPremintingERC1155Direct`.

**My opinion:** have one creation function that takes a params struct with "who's the beneficiary" and "is this a third party" as data. Content funding then becomes "a project whose beneficiary is a channel" rather than a separate stack.

## What I'd like to discuss
1. **The assurance pool:** which parts of the scout/reimbursement/forgo/donate-normally behaviour does the product actually need?
2. **Notes policy:** can we cut it down to one delay plus a donor veto?
3. **Gas:** can we drop EntryPoint v0.6, and are you OK merging the vault and paymaster?

I'd start with #1, since it holds user funds and has the most interacting state.

# Me

Let's talk through #1 and #2. #1 first.

# Opus

You already took out most of the scary part of #1 in ADR 0030. The reimbursement math is now three one-line formulas with fixed denominators, and I wouldn't change it. What's left is two other things: a lifecycle spread across many flags, and a balance argument that works but isn't written down anywhere.

## Problem A: the lifecycle is about 8 flags pretending to be one state machine

To answer "what stage is this project in?" today, you combine `_conditionSet`, `_successLocked`, `_conditionLockable`, `succeededAt`, `failureRecorded`, `acceptanceClosed`, `potState`, the time-derived `effectivePotState()`, and the condition's live `hasSucceeded()`/`hasFailed()`. Each `require*` helper checks a slightly different subset of these. Some symptoms:
- `requireBuyingAllowed` and `requireNormalBuyingAllowed` differ only in `_hasSucceeded()`. That one difference encodes the rule "scouting closes at success, but normal donations continue until the claim."
- `_refuse` has to branch on whether the project has succeeded and then pick between `_noteSuccess(); _release()` and `_recordFailure()`.
- If someone calls `redeemPools` on a pot that has already been claimed, it reverts with `ClaimWindowStillOpen`, which is the wrong reason.
- `hasFailed()` and `hasSucceeded()` each mix stored flags with live condition queries in a different way.

**Proposal:** one stored `Stage` and one `_sync()` that every external function calls first.

```
Funding ──condition succeeds──▶ Succeeded ──recipient claims──▶ Claimed
   │                               │
   │ condition fails,              │ recipient refuses, or the claim
   │ or recipient refuses          │ window expires
   ▼                               ▼
 Failed                         Released
```

- `_sync()` only moves forward. In Funding, it checks whether the condition has succeeded (if so it locks success, records `succeededAt`, and moves to Succeeded) or failed (moves to Failed). In Succeeded, it checks whether the window has passed (moves to Released).
- Each action then names the one stage it needs:

| Action                 | Allowed in         |
| ---------------------- | ------------------ |
| scout buy              | Funding            |
| normal donate, forgo   | Funding, Succeeded |
| reimburse              | Succeeded, Claimed |
| claim                  | Succeeded          |
| refund                 | Failed             |
| redeem                 | Released           |
| withdraw reimbursement | any                |

- About 8 flags shrink to `stage` plus `succeededAt`, and `acceptanceClosed`, `failureRecorded`, `potState` and `effectivePotState` all go away.
- The rules from ADRs 0027 and 0028 (failure is terminal, an expired window blocks things before anyone records it) fall out automatically because `_sync` runs first.
- The `requirePotOpen` flag on `reimburse` becomes `requiredStage`, which is the same rule stated more plainly.

## Problem B: the balance argument isn't visible

The numbers do add up, but only if you notice one thing: money from reimbursers never goes into `pot`. In effect it buys the scouts' claim on the pot. In the Released stage, the pot of scout and donated money pays out like this:
- each scout gets their unreimbursed share
- each reimburser gets back what they put in
- each donor gets back what they donated

Those three add up to `(scoutShares − reimbursed) + reimbursed + donated = pot`. Separately, the money reimbursers sent sits outside the pot and is what scouts withdraw. I had to work that out by hand. It should be:
1. a comment block at the top of the contract with exactly that equation, and
2. a property test that checks, after every step, that the contract's token balance is at least what it still owes.

## Smaller cleanups (no change to behaviour)
- **Flatten the inheritance.** As far as I can see, `MultiERC1155AssuranceContract` is the only real implementation of `AssuranceContract`. The base contract's `withdraw()`, which pays out by `balanceOf`, is dead code that gets overridden. The hook functions in `ERC1155PrimaryMarket` just add an extra layer to read through. I'd write one contract and keep the variants (Beneficiary, FixedController, ClaimTicket, Creator) as thin subclasses that override only who the recipient is and who can claim. I haven't checked how much those variants rely on the current hook structure.
- **Remove the duplicate entry points:** `claim`/`withdraw`, `redeemPools`/`reclaimUnclaimedShare`, and `reimbursableAmount`.
- **Use fewer money counters.** Three counters track money coming in. `_totalReceivedValue` is the funding progress, and as far as I can tell it should always equal `totalScoutShares + donatedSupply`, so it could be calculated instead of stored. `totalPaid` exists only for the `MAX_TOTAL` overflow cap.

## Questions before I'd change anything
1. **Refusing:** is refuse-after-success a feature you need, or would just letting the claim window expire be enough? Dropping it removes the Succeeded → Released branch that a person triggers.
2. **Reimbursing after the claim:** reimbursement is allowed after the recipient has claimed, and at that point the reimburser's money is an irrevocable gift to the scouts. Is that a flow you want, or would you rather reimbursement stop at the claim? Stopping it would remove `requirePotOpen`.
3. **Variants:** are all four needed for launch? ClaimTicket is the one I'm least sure about.

Once these are settled I'd move on to #2 (notes), where I expect the cuts to be bigger.

# Me, to Sol

Read workflow/reviews/smart-contract-simplification-2026-12-08.md. Do Opus's simplification ideas (for the assurance contract, don't worry about the rest yet) make sense? Would they make a significant difference?

# Sol

Yes. Opus’s lifecycle diagnosis is right, and fixing it would make a significant difference to how easily you can audit the assurance contract. I’d centralize the lifecycle rules, flatten the two single-use base contracts, and keep the reimbursement rules. I’d change one important part of the proposal: when success gets recorded.

**Use a lifecycle enum, but preserve the distinction between live and recorded success.** Today, a condition reporting success closes scout purchases immediately. The claim clock starts only when success is recorded through `noteSuccess`, reimbursement, claim, or refusal. Opus’s `_sync()` would let an ordinary donation or forgo lock success and start that clock. That matters for cancellable conditions, where live success can still lapse. Expiry also needs to be visible to read-only callers before anyone submits a release transaction. I’d use one shared lifecycle calculation for those reads and have the relevant actions record transitions explicitly. That still removes redundant flags and gives you one place to check which money movements are allowed. The action table also needs one correction: today a scout can forgo after claim if reimbursement hasn’t started. AssuranceContracts.sol · CancellableCondition.sol

**Flatten the base contracts.** `MultiERC1155AssuranceContract` is the sole implementation of both `AssuranceContract` and `ERC1155PrimaryMarket`. Folding those in would let you read a purchase or refund from eligibility through bookkeeping to transfers without chasing hooks across three files. Keep `IdentityHeldProceeds`, which already isolates payout authorization. ClaimTicket also has a signed redemption flow that reads `acceptanceClosed` and checks expiry itself, so the lifecycle refactor should route that check through the same rules. Alias cleanup is smaller and needs an ABI pass. In particular, `withdraw` already reverts on identity-held variants. ERC1155PrimaryMarket.sol · IdentityHeldProceeds.sol · ClaimTicketAssuranceContract.sol

**Write down and test the solvency invariant.** Opus’s equation describes how the pot is allocated at release, before payouts and subject to rounding down. The stronger test would exercise both obligations independently: the pot covers remaining redemptions, and reimbursement cash covers scouts’ earned but unwithdrawn amounts. I’d also keep `_totalReceivedValue` for now. Opus’s proposed formula stops matching it after release because redemption decreases `donatedSupply` while recorded funding progress stays put. AssuranceContracts.sol · ADR 0030

I’d keep post-claim reimbursement. ADR 0028 explicitly calls it central, and `requirePotOpen` protects a payer who submits before claim from losing their conditional redemption right while the transaction is pending. Dropping refusal after success would save one transition, but expiry still needs the same release and redemption machinery, so there’s little simplification there. ADR 0028

The meaningful win is that a reviewer could answer **“Can this action move money now, and what will the contract still owe afterward?”** from one lifecycle policy and one accounting invariant. ADR 0030 already made the reimbursement math simple enough to leave alone.



# Me

Yes, "once success is reached, it's permanent" sounds good to me. Whereas "success, then nobody recorded it, so it failed" sounds confusing and annoying.

**Decision (#1):** Lifecycle is one `Stage` enum, with success recorded eagerly. Whenever any action sees live success, it records success (calling `lockSuccess`) and starts the claim window. Also a view that works out the current stage for read-only callers. Sol's corrections apply: forgo is allowed after the claim until reimbursement starts; keep `_totalReceivedValue`; the solvency test checks two obligations (pot vs redemptions, reimbursement cash vs earned-but-unwithdrawn); ClaimTicket goes through the shared lifecycle; keep refuse-after-success and post-claim reimbursement.

I've added that decision for #1 to the end of `workflow/reviews/smart-contract-simplification-2026-12-08.md`.


# Opus on the DelegatableNotes stuff

## #2: `DelegatableNotes`

I read ADR 0017 and the waiting-period spec. The policy layer has a real reason behind it: the donor shouldn't have to look at every ordinary spend. But almost all the hairiness comes from one feature, the **fine list** (the donor's list of trusted beneficiaries, whose projects get the shorter "unsuspicious" wait). And by ADR 0017's own admission, that feature does nothing for the main way projects get created.

> "Website projects created through `createERC1155AndAssuranceContractForBeneficiary` do not match this criterion. They claim later. The fine list does nothing for them…"

### What the fine list costs
- **`SpendRouteVerifier`:** for each authorized factory, it checks the market was deployed there, has the same registry, and that the recipient is still the current payout address.
- **Snapshots of the waits:** `pendingPolicies` copies them at schedule time. `setUnsuspiciousDelay` updates the copy, but `setSpendDelay` deliberately doesn't.
- **Deadlines that move after scheduling:** `_revisePending` recomputes them when the list or the short wait changes.
- **`executeScheduledSpend` returning without reverting** so that a moved deadline persists.
- **Fine-list bookkeeping on every split, receipt and refund note:** `fineListIds` arrays, copied and deleted each time.
- **A big share of why the contract hit the 24 KB limit (EIP-170).**

### Flaggers and strict mode
These pay for themselves even less:
- Outside strict mode, a flag only emits an event, which an off-chain notification could do just as well.
- In strict mode, a flag pauses the spend. That protects the donor only while she isn't watching, and she can already cancel any pending spend.

### What I'd keep
- **A note:** donor, delegate, amount, token.
- **One delay per note.**
- **One pending spend per note, with a deadline fixed when it's scheduled.**
  - Delay 0 means the delegate spends immediately.
  - Otherwise the delegate schedules a spend of the whole note.
  - The donor can approve it early or cancel it.
  - Anyone can execute it after the deadline.
  - Revoking or replacing the delegate clears it.
- **Receipt notes and their reimbursement claims, unchanged.** That's real functionality tied to #1, and fairly clean already.

That removes `SpendRouteVerifier`, `pendingPolicies`, the deadline revision, the fine-list and flagger storage, strict mode, `_classification`, and the `SpendClassResolved` and `SpendFlagged` events. It probably also lets `ReceiptMarketCalls` fold back into the main contract. `RecurringPledges` loses the matching template fields.

### Side cuts to consider
- **ETH notes:** `deposit` accepts ETH, but every purchase path needs an ERC-20, so an ETH note can only be reclaimed. I'd drop ETH.
- **Stale spec:** `waiting-period.md` still talks about chains, hops and leaves. ADR 0031 moved to one donor and one delegate, so whatever we decide, that spec needs rewriting.

### Questions for you
1. **Fine list:** are you willing to drop it? If you want the idea later, the simplest version that would actually work is "spends to these beneficiary IDs skip the delay", with the beneficiary ID checked when the spend is scheduled and the deadline never revised. That would need claim-later projects to count, which ADR 0017 rejected on purpose.
2. **Flaggers and strict mode:** drop them, and let watchers alert the donor off-chain?
3. **Delay edits:** after cutting the rest, the simple rule is that a spend keeps the deadline it got when it was scheduled. Does that match your intent? I think it does: the spec already says a delay change doesn't affect an in-flight spend.

# Sol

Yes. I’d adopt Opus’s **one delay per note, one fixed deadline per scheduled spend** proposal. It would make `DelegatableNotes` materially easier to audit. The biggest win is that you could tell when a pending spend becomes executable from the schedule itself. Today that answer can depend on the beneficiary’s current payout address, the donor’s current fine list, and two delays copied at scheduling. Execution can even succeed as a transaction while only updating the deadline and leaving the spend pending. DelegatableNotes.sol

**Drop the fine list and the shorter delay.** ADR 0017 already says the website’s claim-later projects cannot qualify. The distinction is intentional. A donor who trusts the current controller of a name may be paying a different controller by the time proceeds are claimed. I’d drop the exception outright and keep early approval for a donor who wants a particular spend to go through sooner. Later delay edits should apply only to new schedules. That preserves the existing rule for edits to the standing delay and removes the separate rules for reclassifying pending spends. ADR 0017 · DelegatableNotes.sol

**Drop flaggers and strict mode if you’re comfortable giving up a watcher’s power to stop a spend.** That’s the one capability Opus understates. A trusted flagger can freeze a spend while the donor is offline. An off-chain alert still needs the donor to act before the deadline. I’d accept that trade for the simpler model unless you expect donors to rely on someone else to intervene. Keep both donor and delegate cancellation, donor early approval, and permissionless execution after the deadline. DelegatableNotes.sol

**The simplification reaches beyond the scheduler.** Cash splits, receipt creation, and cash returned from receipts would carry one delay instead of a policy with lists. Recurring pledges would carry one delay too. `SpendRouteVerifier` can go while the existing authorized-market check stays. I’d also make scheduled execution authorize the specific saved purchase explicitly, so a reviewer can see why the shared purchase path accepts it without having to track the contract-wide `scheduledExecution` switch. Keep receipt accounting as-is. Folding `ReceiptMarketCalls` back in is plausible, but I haven’t measured the resulting deployed bytecode against the size limit. DelegatableNotes.sol · RecurringPledges.sol · ReceiptMarketCalls.sol

I’d make the ETH cut separately. Native ETH can be deposited and reclaimed, but it has no usable purchase path and the SDK exposes `depositETH`. It’s a sensible cleanup with a smaller payoff. The substantial change is making the donor’s veto window predictable without changing how notes hold funds or recover them from receipts. DelegatableNotes.sol · SDK delegation actions
