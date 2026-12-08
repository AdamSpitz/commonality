# My prompt, thinking about whether we can simplify the smart contracts

Please take a look at our various smart contracts. IIRC, most of them are pretty straightforward (so I'm not too worried about their correctness), but a few are hairier. Tell me which ones are hairier, and then I want to talk them through and see if we can come up with ways to simplify them. That is, I don't just want them to be correct, I want them to be *obviously* correct. (If possible, while still maintaining the functionality we need. I'm not averse to modifying the functionality for the sake of simplicity as long as the result still basically accomplishes what we want these contracts to accomplish in terms of the needs of the overall product. But if the product actually requires them to be complex in some annoying way, then so be it.) Form some opinions and tell me what they are and then we'll talk.

# Astra's response

**`DelegatableNotes` is the hardest contract to reason about as a whole. `AssuranceContracts` has the hardest accounting. I’d talk through `AssuranceContracts` first.** The reimbursement promise it implements also creates some of the hardest cases in `DelegatableNotes`. One product decision could simplify both.

**1. `AssuranceContracts` — what does an early funder own?** Suppose Alice and Bob each put in $10 before a project succeeds. Carol later puts in $6 to reimburse them. Alice has now earned $3 and has $7 still eligible for reimbursement. If Alice gives up her remaining claim, the intuitive rule is that she keeps her $3 and future reimbursements go to Bob. The contract has to deliver that result even if Alice never collected her $3, the division produced fractions of a token unit, and there are too many funders to update individually. There’s a second question if the recipient refuses the pot: who gets back the portion Carol paid for? These rules interact. The project’s own decision record documents an earlier accounting model that could promise 14 units from 13 paid in. [AssuranceContracts.sol](../../hardhat/contracts/individual-projects/AssuranceContracts.sol) · [Fractional reimbursement decision](../../specs/decisions/0026-preserve-fractional-reimbursement-through-forgo.md)

My first proposal would be **let people choose at contribution time whether they want reimbursement, then fix their choice once reimbursement opens**. That preserves the core idea that early funders take a risk and later donors can repay them. It gives up the ability to redirect one’s remaining reimbursement to other scouts after seeing how the project does. In exchange, the initial eligible balances could stay fixed, making cumulative reimbursement per initial unit a plausible accounting model again. Rounding and refused proceeds would still need explicit rules. I’d test this proposal against the existing exact-rational model before committing to it. Merely dropping *partial* forgo buys less than I initially expected: full forgo still changes everyone else’s future entitlement. [Pool design decision](../../specs/decisions/0025-reimbursement-pool-chain.md) · [Accounting model tests](../../hardhat/test/ReimbursementPoolsModel.test.js)

**2. `DelegatableNotes` — which rights travel with the money?** The basic story is small: a donor gives someone authority to direct funds and can take that authority back. The difficult part is explaining a sequence such as “replace the delegate on half a note after a purchase.” Now you have to account for the receipt, reimbursement already withdrawn, remaining reimbursement rights, and who controls each resulting piece. Even before purchase, a scheduled spend has timing rules that depend on both the policy when it was scheduled and its subsequent classification. Reading each function in isolation doesn’t tell you the whole outcome. [DelegatableNotes.sol](../../hardhat/contracts/delegation/DelegatableNotes.sol) · [Spend classification decision](../../specs/decisions/0017-spend-classification.md)

I see two independent simplifications. **Keep delegation on unspent money and return proceeds from a completed purchase directly to the original donor.** That gives delegation an obvious endpoint and removes the need to divide a purchased note’s financial history when delegates change. The loss is automatic recycling: the donor would have to delegate returned funds again. Separately, the product already chose one delegate per note. For a fresh deployment I’d represent that literally as a donor and an optional delegate. The current chain commitment and caller-supplied address arrays make readers reason about chains the product no longer lets users create. Existing longer-chain notes would need an explicit retirement path if compatibility matters. [One-hop delegation decision](../../specs/decisions/0016-one-hop-delegation.md)

**3. Sponsored gas — the hard part spans several contracts.** A reviewer has to follow a proposed account call through decoding, sponsorship eligibility, spending limits, and eventual settlement against a tank. `DeployerGasTank` also manages deposits across paymaster faces. I’d preserve the product feature that anyone can fund gas for someone else’s project. The first thing I’d question is how many account-call forms and paymaster versions actually need support at once. A smaller accepted surface would make “this sponsor agreed to pay for this action” easier to verify. The price is that some clients or actions would require users to pay their own gas. [DeployerGasTank.sol](../../hardhat/contracts/sponsored-gas/DeployerGasTank.sol) · [AccountCallDecoder.sol](../../hardhat/contracts/sponsored-gas/AccountCallDecoder.sol) · [Paymaster decision](../../specs/decisions/0001-custom-onchain-paymaster.md)

**4. Factories and beneficiary control — worth a walkthrough, lower priority for redesign.** `ProjectFactory` and `CreatorAssuranceContractFactory` are long, but much of their length comes from creating and wiring a project in one transaction. I’d keep that atomicity. The more interesting review target is `BeneficiaryRegistry`: who may act for a beneficiary while a claim is waiting, after control changes hands, or after a project is disavowed? I’d start with a table of actors and permitted transitions. If that table is simple, the implementation has a clear target. If the table itself is hard to explain, that’s the product discussion. [ProjectFactory.sol](../../hardhat/contracts/individual-projects/ProjectFactory.sol) · [CreatorAssuranceContractFactory.sol](../../hardhat/contracts/content-funding/CreatorAssuranceContractFactory.sol) · [BeneficiaryRegistry.sol](../../hardhat/contracts/content-funding/BeneficiaryRegistry.sol)

This was a design review by inspection. I made no code changes and didn’t run the tests. **The question I’d start with is: what user story do we lose if Alice can choose “reimburse me” or “this is a donation” up front, but can’t change that choice once later donors start paying?** If there’s a strong story, the current accounting is buying something concrete. If there isn’t, that’s where I’d spend the first simplification effort.


# Me

I wouldn't exactly *mind* making the product rule be "let people choose at contribution time whether they want reimbursement, then fix their choice once reimbursement opens", but I don't quite understand what that buys me in terms of simplicity. Why would that be simpler? (Explain this to me without jargon, and as if I'm not too familiar with the code; it's been a long time since I looked at it myself, and I never looked at the most recent version of it.)


# Astra

It buys you one simpler rule: **you can figure out what each early funder is owed from the total amount repaid, without needing to know when each repayment happened.**

Suppose Alice and Bob each put in $10 and both choose to be reimbursed. Every dollar that comes back is split 50–50, up to their original $10 each. If later donors have repaid $8 in total, Alice has earned $4 and Bob has earned $4. If Alice already collected $3, she can collect $1 more. That calculation works whether the $8 came in all at once or a penny at a time.

Now let Alice change her mind halfway through:

- The first $6 comes back. Alice and Bob earn $3 each. Neither has collected it yet.
- Alice says, “I’ll keep the $3 I’ve earned, but give up my claim on the rest.”
- Another $2 comes back. Bob gets all of it. Alice is now owed $3 and Bob is owed $5.

The same $8 came back, but **when Alice opted out** determines how to divide it. Had she opted out before the first repayment, Bob would be owed all $8. Had she waited until after the second, they’d be owed $4 each. And the current rule lets her give up *part* of her remaining claim, which changes the split again.

With two people, you could just write down everyone’s new balance after each payment. The contract has to handle a project with thousands of funders without making each new donor pay the cost of updating thousands of balances. So it does bookkeeping that lets Alice show up much later and still collect exactly what she earned under each split, down to fractions that might eventually add up to a whole unit. **Changing the split while preserving what everyone earned under the old split is the hard part.**

My earlier suggestion was broader than necessary. People could still change their minds **before the first reimbursement**. What buys the simplicity is fixing everyone’s share once repayments start. You’d still have to track how much each person has collected, handle rounding, and decide what happens if the project recipient refuses the money. The narrower win is that you could explain and check each funder’s entitlement with one calculation: **their fixed share of everything repaid so far, minus what they’ve already collected.**


# Me

Okay, I'm sold on the reimbursement thing.

I also agree about changing the way delegatable notes are represented - let's embrace the one-hop thing and not bother with the chain stuff anymore.

## Follow-up on delegatable notes

We also agreed on a narrower simplification for receipts. **Cash notes can split. Each receipt note stays whole.** Refunds and reimbursements carry the receipt’s current delegation and spending rules forward. Making the delegate ask the donor to re-delegate every repayment would give the delegate a reason to be overly cautious about funding projects.

Suppose Alex spends $60 of a delegated $100. The remaining $40 is cash and can be split. If the project fails, Alex can exchange the whole receipt for a cash note. If the project succeeds and $12 becomes available as reimbursement, Alex can collect a $12 cash note and keep the receipt for later payments. In both cases Alex can put the returned money back to work without another decision from the donor.

The donor can still take back the whole receipt or assign it to another delegate. What the donor gives up is redirecting half of an existing receipt while Alex manages the other half. That buys a concrete simplification: each receipt keeps one record of what it has earned and what has been collected. Today a split has to divide even the fraction of a payment too small to collect yet. Under the proposed rule, changing who directs a receipt never requires dividing its financial history. Once a payment comes out as cash, the donor can split that cash as usual.


# Me

Read the discussion and tell me whether the decisions make sense. Will these be genuine simplications? Worth doing? (I'm not worried about backward compatibility, we have no users yet.) Any other thoughts?


# Grok

Yes. These are real simplifications, and with no users they are worth doing together. They delete the two mechanisms that are hard to explain, not just hard to read.

## Reimbursement: freeze the split when the first repayment lands

The hard part of `AssuranceContracts` is not “pay people back.” It is “let Alice shrink her claim after some money has already come back, while everyone else keeps exactly what they had earned under the old split, including fractions too small to withdraw, without updating every funder.” That is why the contract keeps a running product, per-holder checkpoints, and remainder dust, and why an earlier model could promise 14 units out of 13 paid in.

If nobody’s share changes after the first reimbursing dollar, that machinery is unnecessary. Each reimbursable funder is owed their fixed share of everything repaid so far, minus what they have already collected. That is ordinary “reward index” accounting. You still track withdrawals, and you still need an explicit rounding rule and an explicit rule for a refused pot. Those are small, local rules. They are not the thing that made the model unsound.

Freeze at the first repayment, not at contribution time. Changing your mind while the project is still only raising does not create history, so it is cheap. Freezing at deposit time is a product restriction you do not need for the simplification.

What you give up is a power-user move: “I already got some back; give the rest of my claim to the other scouts.” I would not keep the current accounting for that. If it matters later, add a blunt version: forgo the remainder and accept that unpaid dust may be lost or swept, instead of preserving every fraction across the old split.

## Notes: store a donor and an optional delegate

One-hop is already the product rule. The chain hash and the caller-supplied address arrays exist so the contract can represent chains the product does not allow. Every spend, revoke, and replacement has to re-prove “this chain is still exactly these people.” Replacing that with `donor` and `delegate` (or zero) makes authorization a field check. That is a genuine cut in `DelegatableNotes`, which is about 1,650 lines, much of it chain verification.

Do not keep “replacement mints a new note id” from the one-hop decision once partial chain replacement is gone. That rule existed so a stable id would not change hands under a delegate during a partial split. With no users, a receipt should keep one id and a mutable delegate. Callers should not have to follow an event to the accounting identity.

## Receipts stay whole

This is the right companion cut. `PoolNoteAccounting.split` is where a receipt’s unpaid fraction gets divided so two delegates can each own part of the same financial history. If a receipt cannot be split, that function goes away. Moving the whole position to a new cash note on refund or reimbursement is obviously correct. Splitting is allowed again only after the money is cash.

Carrying the receipt’s current delegate onto returned cash is the right product call. If every repayment bounced to the donor, a delegate would hoard unspent cash instead of funding projects. The donor loses only “reassign half of this open bet.” They can still take the whole receipt back, or split cash before it is spent and after it comes back.

## Do them as one accounting generation

Either cut alone leaves the other footgun. Frozen shares with splittable receipts still requires fractional splits. Unsplittable receipts with mid-stream forgo still requires the product model. Together, purchase, repayment, withdrawal, and “hand this receipt to someone else” can each be checked without replaying the other’s history.

This is a rewrite of the reimbursement math and of note identity, not a cleanup. Keep the existing exact-rational tests as the oracle for the narrower rule, then delete the forgo-specific integer candidate. While you are there, drop legacy reimbursement paths (`earnedLegacy`, accounting version 2). There is nobody to be compatible with, and those paths are how “obviously correct” dies.

What these decisions do not simplify: scheduled-spend classification, refused-pot and expiry rules, and sponsored gas. Leave gas alone until the money contracts are obvious. Multiple paymaster versions are a separate “we have no users” cut, not part of this one.
