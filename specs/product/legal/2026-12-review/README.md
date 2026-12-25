# Legal analysis, December 2026

**Current analysis.** Started 2026-12-10. Not legal advice. A map of where to spend lawyer time and money. Adam lives in Canada and users may be in the US, so both countries matter.

The [directory index](../README.md) lists the topic files. The previous full ranking is the [July 2026 analysis](../2026-07-review/README.md). This file restates the current picture; it does not assume you have read July. Add to the [notes log](#notes-log) at the bottom as we go.

Questions to take to a human lawyer, written narrowly on purpose: [lawyer-questions.md](../lawyer-questions.md), plus the [four securities questions](../retroactive-funding-redesign.md#open-questions-for-the-securities-lawyer). Those are the consult. This file is the story behind them.

## What the project is

Commonality is open contracts and operated websites for funding work that matches a shared cause, without a central organization picking the projects.

People publish statements and sign them. Sites we run are lenses on that graph: they do not rank projects or run a general directory. Funding is non-custodial. The contracts hold the money. We do not take a cut of the flow. Users bring their own wallet. Card purchases go through Coinbase, not us.

Two funding shapes matter legally:

- **Assurance funding.** Money is pledged toward a goal. If the goal is not met, contributors get their own money back.
- **Early funding that can be repaid at cost.** Someone funds a project before later donors arrive. Later donations pay that person back, pro-rata, never more than they put in. The claim cannot be sold or transferred. There is no bonus. This is the LazyGiving / repayment-pool design. See [retroactive-funding-redesign.md](../retroactive-funding-redesign.md) and [ADR 0003](/specs/decisions/0003-reimbursement-only-retroactive-funding.md).

A third shape is newer and is the risk that grew: **fund now, claim later.** Anyone can start a pot for a website, organization, or named person who has not agreed. The contract holds the money for whoever later proves control. The named party can refuse. Contributors get their own money back if nobody claims. We never hold it. See [fund-now-claim-later.md](/specs/product/fund-now-claim-later.md).

We also run political sites on the same system (Civility, Common Sense Majority, and issue campaigns). Working decision, not a legal conclusion: those stay in the same company. See [ADR 0035](/specs/decisions/0035-one-company-operates-reference-verticals.md).

The company is 18448311 CANADA INC. (filed 2026-12-15). Details: [incorporation.md](../incorporation.md).

## Why we think the design is on the safer side

These are working theories, not conclusions. The point of the lawyer consult is to test them.

- **Repayment at cost, non-transferable, no bonus** is as far from an investment as this idea can get while still helping early funders. A thing that cannot pay more than you put in, and cannot be sold, is hard to describe as a security. Public track records stay raw (each person's record, never an average return). Delegation is one named hop and unpaid. Paying a delegate, allowing a transfer, paying back more than cost, or talking about returns would bring the risk back. Detail: [securities.md](../securities.md).
- **We are an operator of our own sites, not "just a protocol."** Saying otherwise would be the dangerous framing. Publishing the contracts as open source is the low-risk part. Running the sites, indexer, AI judges, and identity checker is ordinary platform operation, and it needs Terms, a report address, and a person who actually runs the hide list.
- **Fund-now-claim-later is closer to friends passing a hat** than to Kickstarter: we never hold the money, the pot is for whoever later proves control, the named party can refuse, and each contributor gets their own money back. The line we must not cross is pretending the named party endorsed it. That analogy is the brief for the lawyer, not an answer. Question: [lawyer-questions.md](../lawyer-questions.md).
- **Users are the speakers.** We do not rank or feature projects. Operated sites can hide material; the contracts do not have an admin key that freezes a pot. That is deliberate: a freeze key would make us the intermediary the design is trying not to be.
- **Sanctions and illegal content are operator duties, not contract freezes.** Our services refuse to show or help a listed party. A stranger can still send money to a contract directly. Whether that split is enough is a counsel question, already noted in [lawyer-questions.md](../lawyer-questions.md).

## What changed since July

The [July analysis](../2026-07-review/README.md) is the previous full ranking. Since then:

| Change | Legal effect |
|---|---|
| **Repayment pools** for early funders ([ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md), [0030](/specs/decisions/0030-freeze-reimbursement-shares.md)). Still capped at what you put in, no transfers, no bonus. | Same safe shape as before. **But** the ADR wording says scouts "hold for-sale tokens" and the pool "buys" them. That is how the mechanics were explained, not what it is, but a regulator reading it would see a market. See [fix 3](#3-rename-sale-words-in-the-repayment-docs). |
| **Delegation narrowed to one hop** ([ADR 0016](/specs/decisions/0016-one-hop-delegation.md), [0031](/specs/decisions/0031-notes-store-donor-and-delegate.md)). The donor names one person; that person can't pass it on. | Helps. A chain of strangers spending your money looked like money management. One named person is closer to "I asked a friend to pick." |
| **Fund now, beneficiary claims later**, widened from social media channels to websites and organizations ([spec](/specs/product/fund-now-claim-later.md), [ADR 0015](/specs/decisions/0015-per-project-beneficiary-proceeds.md)). | **New risk area.** Strangers can raise money in the name of a real charity or person who hasn't agreed. See [risk 3](#3-raising-money-in-someone-elses-name). Launch this for websites and organizations at mainnet, not creators only. |
| **Operated sites are "lenses"**, and we run no general directory or explorer ([ADR 0008](/specs/decisions/0008-operated-surfaces-are-lenses.md), [0014](/specs/decisions/0014-no-operated-generic-explorer.md)). | Big help. We don't pick winners or rank anything, so we're much less of a publisher of other people's causes. |
| **Privy dropped; users bring their own wallet** ([ADR 0021](/specs/decisions/0021-portable-wallets-not-privy.md)). | Helps. We hold no keys and no account data from a login vendor. |
| **Statement images** chosen by signers, with an image-safety checker and a hide list. | **New content risk** (images are where the worst illegal content lives). Plumbing exists; an operated procedure doesn't yet. |
| **Payment-token allowlist with a guardian** who can switch a token off instantly. | Fine. It is only checked when a project is *created*, so it can't freeze money already in a project. Keep it that way. |
| **Project requests and skill pledges** ("I'd put $500 toward a playground"). | Low risk. They're published intentions; the donor keeps the money and the decision. |
| **Political seed campaigns** (AI pause, Canada–US ties, Civility/CSM) with invented people. | Fine on testnet. Must never reach mainnet looking like real supporters. See [risk 4](#4-politics). |
| **Mainnet domain points at each release on IPFS** ([ADR 0029](/specs/decisions/0029-mainnet-works-dnslink.md)). | Matches the earlier advice: frozen build, but we keep the pointer, so we can still pull or filter our own front door. |

Still not done from the July "before mainnet" list: incorporate, a securities lawyer's opinion, real Terms and Privacy Policy, an operated takedown procedure, sanctions screening, a political-content policy.

## The big risks, ranked

### 1. Running this as an individual, with no company

**The scariest thing, and the cheapest to fix.** Every other risk below lands on Adam personally, with his family's assets, as long as there's no company in between. It's also what turns a bad day ("a regulator has questions") into a very bad one.

- **Fix:** incorporate (a Canadian corporation is the obvious default; a lawyer can say whether a US entity or a non-profit form fits better). Have the company, not Adam, own the domains, deploy keys, service accounts, and any LazyGiving project that pays for Adam's time.
- Doesn't compromise the vision at all.
- **Decision (2026-12-11):** not blocked on anything. Adam will incorporate soon. Practical steps: [incorporation.md](../incorporation.md).
- **Update (2026-12-15):** filed as 18448311 CANADA INC. Ontario OCN/BIN 1001849878. See [incorporation.md](../incorporation.md#status).

### 2. Securities (early funders getting paid back)

**Much reduced since July, still the one that needs a specialist.** The design is now "you can get back what you put in, never more, can't sell it to anyone." That's about as far from an investment as this idea can get while still helping early funders. The remaining questions are narrow:

- Is a promise to repay at cost, only if later donors show up, a "note" or "security" anyway? (Probably not, but it's a real question in both countries.)
- Do public scout track records ("scouted 12, repaid 9") read as advertising returns? The current rule — show each person's raw record, never averages — is the right line.
- Delegation: if a delegate ever gets paid for picking (a fee, a cut), that becomes managing other people's money for profit. **Never add delegate pay without a lawyer.**

Things that would bring the risk right back: letting anyone transfer or sell a repayment claim, paying back more than cost, or marketing copy about "returns" or "earning." The current code and docs are clean of the old wording outside the legal files.

**Decision (2026-12-11):** agreed. No design change. Stay careful about wording and about never adding delegate pay, transfers, or a bonus.

### 3. Raising money in someone else's name

**The risk that grew the most since July.** Anyone can now create a fundraiser for `redcross.org` or a named creator who has never heard of us. Our contracts never let the creator or us touch the money, and contributors get it back if the beneficiary never claims — that's good. The exposure that remains:

- **Charity fundraising laws.** Several US states (and to a lesser degree Canadian provinces) regulate soliciting in a charity's name without its permission, and California regulates platforms that host charity fundraisers. "Fans raised money for you without asking" can look like unauthorized solicitation.
- **Names and trademarks.** A fundraiser titled with an organization's name can look like an endorsement.
- **Sanctions.** Money can sit in a project for a named person or group we have not screened. Getting a usable sanctions list is required anyway. Once that list is in our blocklist format, hiding those names on our sites is the ordinary hide-list path, not a separate project. Rejecting them at project creation is the same list at the existing creation gate. See [things to do](#things-to-do-in-order).
- **Fixes that keep the idea:** bold "not affiliated, they haven't claimed this" wording (already planned); don't use a charity's name or logo as the title, only its domain as the beneficiary; screen beneficiary names against sanctions lists before our sites display them; and a fast "this is my name, take it down" path for organizations. Ask a lawyer specifically about unauthorized solicitation.

**Working theory (2026-12-11), not yet checked with a lawyer.** This is closer to "friends take up a collection for the controller of thatcharity.org" than to Kickstarter. We never hold the money; the pot is held by the contract for whoever later proves control; the charity can refuse a project and contributors get their own money back. Not pretending to be endorsed is the line we must not cross. Hope is that this is in principle legal. Still ask the lawyer; "analogous to something legal, and we hold less" is a good brief, not a conclusion.

**What already exists (checked 2026-12-11):**

- Per-project **refuse**: the controller can refuse one project's funds. That returns money to contributors. It does not stop the next project.
- **Restrict future project creation** (`takeBeneficiaryControl`): after proving control, third parties cannot start new projects for that identity. Reversible. Does not edit or cancel projects that already exist.
- Per-project **disavowal**: UI hides that one project. Does not cancel the pot.
- There is **no** general "never collect money for me" that a person or org can set without first doing the identity-claim steps. The creation lock above is the closest, and it requires those steps.

**Takedown shape (decided 2026-12-11):** two layers.

- **On-chain:** no new irreversible "never" switch. Proving control, disavowing existing projects, and **Restrict future project creation to us** is enough. They can change their mind later.
- **Our sites:** still build the email path. They write to us; we add them to the UI hide list. No chain admin key. The runtime hide list today only names content IDs, not domains or projects, so this is new work, not a config tweak.
- Candidate or party projects use that same UI list. See [risk 4](#4-politics).

### 4. Politics

Civility, Common Sense Majority, AI pause, and Canada–US ties are political by design, and some of the judging and statement-writing is done by our AI. Two separate worries:

- **Election rules.** Canada regulates third-party political advertising and spending during and before federal elections; the US has similar rules for money tied to candidates. Funding *issue* work is generally fine; funding or promoting a candidate or party is where rules bite. **Decision:** do not write a candidate/party ban into the contracts. Terms say our sites don't host candidate or party projects. We hide them on our UI if we see them or someone reports them. We do not rank or feature projects, and Commonality-the-org does not fund gas tanks, so we are not paying for those projects or promoting a list of them. That removes the two concrete "we gave them something" worries. The remaining question is only whether operating the page where people contribute is itself advertising. Ask that only if a consult is already booked; it is not a reason to add a chain ban.
- **Fake people on real systems.** The seed campaigns invent supporters for political statements. On testnet that's test data. If any of it ever shows on mainnet, it is fabricated political support. **Hard rule: no invented people or signatures on mainnet.** Add a check for this.

### 5. Being the operator of the sites and services

Same story as [July](../2026-07-review/README.md), somewhat better. We run the main sites, the indexer, the AI judges, and the identity checker. The honest stance is still "we're an opinionated operator of our own sites, on top of open contracts," not "we're just a protocol." What's needed is mostly paperwork: Terms, an acceptable-use policy, a monitored report address, and a written takedown procedure (the hide list exists in code; nobody is assigned to run it).

**Decision:** do this before mainnet. Day-one operator is Adam.

### 6. Illegal images and other content

Now that statements can carry images, there's a small chance of seeing the worst kind of illegal image. The US and Canada both require reporting child sexual abuse material once a service knows about it. The safety checker and hide list are the right tools; we need the procedure (who looks, how fast, who to report to) before mainnet. Low probability, very high stakes, and cheap to prepare.

**Decision:** write that procedure. Adam runs it on day one.

### 7. Privacy

Signing a statement is permanent and public, and many statements are political. Privacy law (Canada's PIPEDA, Quebec's Law 25, the EU's GDPR if Europeans use it) gives people rights to erase data that we can't technically honor on a blockchain. Fixes: say so plainly before the first signature, encourage separate wallets for sensitive causes, and keep our own off-chain copies (indexer, server files) deletable.

**Decision:** say it plainly, and encourage separate wallets.

**Indexer check (2026-12-11): not done.** The indexer still stores and serves everything it indexes. The hide list is a UI (and, in one case, platform-API) filter. A re-sync today would keep blocklisted rows. Spec already says the indexer should apply the same policy; that serving-layer filter is unbuilt. Build it before treating "we can delete our copies" as true.

What "privacy work" would mean if we openly serve Europe is [still to discuss](#still-to-discuss).

### 8. Lower risks

- **Money laundering / stolen cards:** Coinbase handles the card side; we never hold money. Keep it that way.
- **Being a money transmitter:** low, because we never hold funds and take no cut of the money flowing through. If we ever take a percentage of donations, revisit.
- **Tax receipts:** low. We say clearly that we don't issue them and that only the recipient can.
- **AI judgments about named creators:** low, because the AI only publishes positive results; a failing creator gets silence, not a bad score.

## What you can go ahead with

These look fine to keep building as planned:

- **The contracts themselves, published as open source.** Publishing code is well protected in both countries.
- **Statements, signing, causes, the implication graph, and the trust graph.** Users are the speakers. The "lens, no ranking" design keeps us out of the publisher role.
- **Assurance contracts and refunds** (all-or-nothing funding with money back if the goal isn't hit).
- **Repayment of early funders, exactly as designed now** — capped at cost, no transfers, no bonus.
- **One-hop delegation without fees.**
- **Project requests and skill pledges.**
- **Gas tanks funded by creators**, not by us.
- **Bring-your-own wallet, and fiat through Coinbase.**
- **Anything on testnet**, including the political seed campaigns.
- **Raising money for Adam's own time** through a LazyGiving project, as long as it's clearly labeled as the operator's own project (and, ideally, owned by the company).
- **Fund-now-claim-later for websites and organizations**, with the unaffiliated wording, as long as the takedown path in risk 3 is real before mainnet.

## Things to do, in order

1. Incorporate. Move domains, keys, and accounts into the company. Filed 2026-12-15 as 18448311 CANADA INC. (Ontario OCN/BIN 1001849878). Steps and status: [incorporation.md](../incorporation.md).
2. Book one securities consultation (Canada, ideally with a US referral) with the [four questions already written up](../retroactive-funding-redesign.md#open-questions-for-the-securities-lawyer), plus the delegation question and the "fund in someone else's name" question (including the collection analogy below). Narrow questions are much cheaper than "is this legal?"
3. Rename sale words in the repayment docs (below). Done 2026-12-11 in the living spec and in ADR 0025's narrative. [ADR 0034](/specs/decisions/0034-repayment-not-a-sale.md) records why an accepted ADR was reworded. Code names can follow when convenient.
4. Sanctions, as an operator duty, not a contract freeze. Get a usable list: a vendor feed for wallet addresses, plus a person matching listed names to domains or channels when that is not mechanical. Apply it everywhere we operate (sites, project creation, indexer, identity verifier). That stops our services from showing or helping a listed party. It does not, and must not, make the contract freeze a pot. Ask counsel whether that covers an operator who never holds the funds. Today's hand-maintained `BLOCKED_CHANNEL_IDS` is not this list.
5. Write the operator procedure and assign it to Adam: report address, UI hide list that can name a domain or project (not only a content ID), image procedure, and the email path for "hide this name on our sites." Candidate and party projects use this same list. No chain admin key. Draft procedure: [operator-procedure.md](./operator-procedure.md). The runtime hide list now accepts `deniedProjects` and `deniedDomains` as well as content ids. A monitored report address still has to be chosen and published.
6. Make the indexer actually drop or refuse to store what the operator blocklist names, so a re-sync does not bring it back. Say in the privacy policy that chain history cannot be erased and that our own copies can. Done for our event store: `INDEXER_OPERATOR_BLOCK_ADDRESSES` and `INDEXER_OPERATOR_BLOCK_DATA_IDS` skip a matching log on ingest and delete a matching row already stored, including after a wipe-and-resync. That does not erase the chain, already-published segment files, or copies in browsers. Privacy-policy wording is still the lawyer's item 7.
7. Get Terms, acceptable use, and privacy policy written by a lawyer from the outline in [terms-outline.md](../terms-outline.md). Include: chain data is permanent; use a separate wallet for sensitive causes; our sites do not host candidate or party projects; we are not affiliated with an unclaimed beneficiary. Commonality-the-org does not fund gas tanks and does not rank or feature projects.
8. Add a check that no seed people or invented signatures reach mainnet. Done for the fake-data write path: `assertFakeDataChainAllowed` refuses every chain except local Hardhat and Base Sepolia, with a test. A deploy of real seed statements by a human with a mainnet key is still an operator rule, not a contract ban.

Not on this list: an on-chain admin blocklist. Candidate/party bans and "please stop showing my name" are UI policy unless a later talk says election law or charity law requires more.

### 3. Rename sale words in the repayment docs

[ADR 0025](/specs/decisions/0025-reimbursement-pool-chain.md) and [reimbursement-pools.md](/specs/tech/subsystems/lazyGiving/reimbursement-pools.md) describe early funders as holding "for-sale tokens" that later donors' pools "buy at face value." The mechanism is repayment, but internal docs are exactly what a regulator or a lawyer reads first. Recast as "outstanding repayment claims" that later donations "pay down." Code names can follow when convenient.

**Decided: do this.** Done 2026-12-11. See [ADR 0034](/specs/decisions/0034-repayment-not-a-sale.md).

## Still to discuss

- **Europe.** Off-chain storage is thinner than a user database, but it is not empty. See the 2026-12-11 notes log. Privacy work if we welcome Europeans is still: say the chain is permanent, delete our copies on request, name a contact. No accounts or emails to build a deletion system around, except server logs and the copies below.

Settled, so they are not open questions: on-chain "never collect" is the existing reversible creation lock after a claim; email-to-UI-hide is still to build; the hat question is in [lawyer-questions.md](../lawyer-questions.md); politics stay off the chain because we do not pay gas or rank projects; a usable sanctions list is item 4 above, and applying it in the UI is the composable hide list, not a separate design.

## Notes log

- **2026-12-10** — Review started. Read the July–October legal files, Report C, and the ADRs since August. Wrote the ranking above.
- **2026-12-11** — Adam's notes folded in. Incorporation is unblocked. Securities: no design change, stay careful. Websites/orgs ship with fund-now-claim-later. Takedowns: on-chain lock-after-claim is enough; email-to-UI-hide still to build. Politics: Terms plus UI hide; org does not pay gas or rank projects. Operator paperwork is Adam's. Privacy copy: say the chain is permanent. Checked code: no identity-wide "never collect" without a claim; indexer does not yet enforce the blocklist.
- **2026-12-11** — Hat question filed in [lawyer-questions.md](../lawyer-questions.md). Off-chain copies that are not "just the chain": indexer Postgres (public event cache, including wallet addresses); platform-api content-submission file (URL, statement id, optional perspective); published-data mirror (statement bytes plus a cursor file); host and Cloudflare logs (typically IP addresses). No user accounts and no email store in those paths.
- **2026-12-11** — Sanctions clarified. The missing piece is a usable list, and that list is before-mainnet work. Policy lists are composable for display: a site subscribes to someone else's list and mixes it in. Money actions (refuse a claim, refuse gas) were deliberately left out of that mix. Hiding a sanctioned name, and refusing to create a project for one, can use the list once it exists. Today's hand block list is not a sanctions feed. The compliance job is stopping our own services from helping, not making the contract refuse the money. Whether that is enough is a counsel question.
- **2026-12-11** — Coding slice, not counsel. Repayment docs recast off sale words. Operator runbook drafted. UI hide list can name a project address or beneficiary domain; browse, project detail, and the Commonality project list honor it. Indexer can refuse to serve named addresses and content ids; it does not delete raw logs. Fake-data writes refuse mainnet.
- **2026-12-15** — Adam submitted the federal incorporation online and paid the $200 fee. For-profit, numbered name, one share class. Legal name: 18448311 CANADA INC. Ontario OCN/BIN: 1001849878. Remaining: minute book, bank account, move domains and accounts. Details in [incorporation.md](../incorporation.md).
