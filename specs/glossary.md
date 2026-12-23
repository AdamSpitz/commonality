# Glossary — Commonality's ubiquitous language

The canonical vocabulary for this system: one word per concept, one concept per word,
used the same way in specs, code, contracts, and user-facing copy.

Related: [jargon.md](./product/jargon.md) covers which *crypto* words we refuse to use in
UI copy. This file covers what our *own* words mean.

**How to use this file.** Before naming a new type, event, route, or piece of UI copy,
check whether the concept already has a word here. If you need a word that isn't here,
add it here in the same commit. If you find code contradicting this file, the code is
wrong (or this file is out of date and needs an ADR — see
[specs/decisions/](./decisions/README.md)).

---

## Part 1 — Settled terms

### The substrate

| Term | Means | Does *not* mean |
|---|---|---|
| **Statement** | A sentence someone might agree with, stored on IPFS, identified by its CID. The atom of the whole system. | A financial statement; a claim about a project |
| **Implication** | An attested "S1 implies S2" arrow between two statements. Almost always AI-generated. | Logical entailment in a strict sense — it's an attestation, and it's revocable |
| **Cause** | A statement *in its role as a funding anchor* — i.e. a statement that projects can be attested as aligned with. Every cause is a statement; a statement becomes a cause the moment someone funds toward it. | A separate entity with its own ID. `causeCid` and `causeRef` both hold statement CIDs |
| **Conceptspace** | The subsystem holding statements + implications + belief state. The floor of the value stack. | The UI site of the same name (that's a *view* onto it) |
| **Sign / signer** | The user-facing act of asserting agreement with a statement, and the person who did it. A signer signed *this exact statement*. | Anything to do with wallet signing — that's a `walletClient` |
| **Belief state** | The technical tri-state stored per (user, statement): believes / disbelieves / no opinion. `setBelief`, `beliefState`. | Merely "signed" — it can also record active *dis*agreement |
| **Supporter** | The *union* of direct signers and indirect supporters reached through the implication graph. Costs nothing. | Someone who gave money — that's a contributor |

### Money

| Term | Means |
|---|---|
| **Project** | A crowdfunding effort run as an assurance contract. Its assurance-contract address *is* its ID |
| **Deployer** | The account that calls the project factory (`msg.sender`). `ProjectCreated` indexes this account. The gas tank (`DeployerGasTank`, `deployerOf`) is keyed to the deployer. Not the project owner, recipient, or beneficiary. Retired names for this role: creator, runner |
| **Project owner** | The Ownable admin of the assurance contract (`owner` / `owner()`). Can set initial immutable receipt prices and transfer that admin role. Not the success payout and not the gas-tank key |
| **Recipient** | The wallet paid if the project succeeds and no beneficiary id is set |
| **Beneficiary** | An identity id (`beneficiaryId`). Success pays that identity's current controller, not `recipient`. Not a synonym for project owner or recipient |
| **Work item** | A particular unit of work a project requests funding for, independent of that project's funding request. One project may fund several items. Within a registry's scope, an item can have at most one active funding request and can be successfully funded once; failed attempts remain in its history. See [structured fundable work](./product/structured-fundable-work.md). A funding request here is the project's assurance-contract attempt, not a [project request](./product/fundable-work-requests.md). |
| **Project request** | A versioned publication of a desired outcome and requirements, inviting someone to answer with a project. It can exist before any provider or project. It is not a work item id and does not reserve a work-registry slot. Not a [skill request](./product/volunteer-discovery.md). SDK `@commonality/sdk/project-requests`. Routes `/project-requests`. Stored kind `commonality.project-request`. Mutable-ref prefix `pr:`. |
| **Skill pledge** | A published note that the author has a named skill and is vaguely willing to use it toward one statement. Skill tags plus one line. Not a signature, not a money pledge, not a funding offer, not a profile. See [volunteer discovery](./product/volunteer-discovery.md). Stored kind `commonality.skill-pledge`. |
| **Skill request** | A published note that the author wants someone with a named skill, willing to use it toward one statement. Same shape as a skill pledge, from the other side. Not a [project request](./product/fundable-work-requests.md) and not a project's funding request. Stored kind `commonality.skill-request`. |
| **Response** | An attributable declaration that a project and named work items are meant to answer one exact project-request version, including scope and exceptions. Not the contract term "proposal" (a third-party project awaiting beneficiary acceptance). |
| **Funding offer** | An attributable, time-bounded intention to contribute an amount toward acceptable responses. Optional note backing is evidence of current funds, not a reservation and not a spend. Distinct from a standing pledge. |
| **Provider acceptance** | The provider's attributable undertaking to meet one exact response and its request version. Separate from beneficiary `acceptWorkProject`. |
| **Work item ID** | A nonempty local UTF-8 string of at most 512 bytes, reused across funding attempts. Ordinary work identity combines the stable beneficiary with the exact local ID; content canonical IDs already identify their channel. The initiator does not affect identity. Creators may choose a meaningful convention or a generated ID (`project:` plus the project address, or `urn:uuid:...`). Registry and attestation hashes follow [work items](./tech/subsystems/work-items.md); an ID alone does not prove real-world uniqueness. |
| **Work identity convention** | A voluntary convention for constructing consistent work item IDs, including any normalization rules. "Canonical" means canonical within that convention. No closed catalog or registered schema is required. |
| **Content item** | A work item consisting of a particular piece of content. Content funding's canonical content IDs are a domain-specific instance of work item IDs in the structured-work direction. |
| **Assurance contract** | The escrow mechanism underneath a project: funds held until threshold-or-deadline, refunded otherwise. The mechanism; "project" is the thing users see |
| **Contribution** | Money funding the recipient's project pot in exchange for recognition receipts. Scout funding closes at success; normal donations remain open until the recipient claims. Refundable on failure, or redeemable if successful proceeds are released |
| **Contributor** | Someone who funded a project. A scout is the subset retaining an at-cost reimbursement right |
| **Scout / scout funding** | A contributor taking project risk before success while retaining the right to at-cost pro-rata reimbursement by later donors |
| **Normal donation** | Money for the recipient's project pot without a reimbursement right. Still refundable on failure, or redeemable if successful proceeds are released |
| **Receipt** | The non-transferable ERC-1155 token you get for contributing. Recognition, not equity, not a reward |
| **Retroactive donation** | Money going into a *successful* project's reimbursement flow, after the fact. Repays scouts at cost. In pool markets, the payer's named buyer holds the replacement principal's conditional redemption right until the recipient claims; post-claim reimbursement is irrevocable |
| **Reimbursement** | What a retroactive donation pays out to an early contributor — at cost, no upside |
| **Forgo** | Before the first reimbursement, give up some or all of a scout claim. Those shares become a plain donation. After reimbursement has started, forgo reverts. Already-earned cash is a withdrawal, not a forgo |
| **Reimbursement pool** | Fixed-share accounting for scout reimbursement. One recipient pot, separate earned cash. No pool id. Shares freeze at the first reimbursement. See [reimbursement pools](tech/subsystems/lazyGiving/reimbursement-pools.md) |
| **Note** | A `DelegatableNote`: deposited funds with a donor and at most one delegate. The delegate can be replaced on the same id. Cash notes can split; receipt notes stay whole |
| **Takeback** | The donor taking delegated authority back. The confirm list starts with every note still delegated in that note's closure. Still `revoke` / `revokeMany`. His handing a note back is the same call and is not a takeback |
| **Partial takeback** | The donor taking an amount back from a delegated note. The delegate keeps the rest under the same rules. She pays from the note she then holds. Not an approval of his spend. See [partial takeback](tech/subsystems/delegation/partial-takeback.md) |
| **Fine list** | Removed. A note has one delay, not a list of payees that skip it. See [ADR 0033](decisions/0033-one-delay-per-note.md) |
| **Unsuspicious / unmarked / suspicious** | Removed spend classes. A delegate spend uses the note's one delay. See [waiting period](tech/subsystems/delegation/waiting-period.md) |
| **Standing pledge** | A *recurring* funding commitment registered with `RecurringPledges`, executed periodically into a note |
| **Fundable-projects board** | The list of aligned work you might fund (heading **Fundable Projects**), inlined on a statement or cause board and also a full page. Code still says `fundingportal*` / `/portal/:statementCid`. Formerly called **portal** and then **cause board**. |

Implementation term: **Funding summary** is the mechanism-independent presentation
of funds received and supported contribution, refund, and reimbursement
capabilities. It is not a new project identity or an authorization to spend.
See [funding boundaries](tech/shared/decoupling.md).

### Judgments people and services publish

| Term | Means |
|---|---|
| **Attestation** | Any signed, revocable, published judgment. The umbrella word |
| **Alignment attestation** | "This project serves this cause". Called a **vouch** in user-facing copy |
| **Vouch** | The user-facing word for publishing an attestation. What the buttons say |
| **Success attestation** | "This project actually delivered" |
| **Trust score** | A user's direct trust setting on another user (Subjectiv). Filtering is by *transitive* trust over these |
| **Attester / Finder / Nudger** | The three AI-service verbs. An attester judges a pair; a finder discovers pairs worth judging; a nudger proposes new things to the graph. (A fourth, *follower*/context-provider, is being extracted as `beat-memory`) |
| **Mediator** | An Ethereum **address** people opt into for parent→modified (or triple) suggestions. A human (edit/republish) or an LLM process may author behind it; listeners subscribe to the address, not the runtime. See [ADR 0012](./decisions/0012-mediator-is-an-address.md). | Not the HTTP `bridge-creator` process itself; not cause-assist |

### Structure

| Term | Means |
|---|---|
| **Subsystem** | A capability: a contract family + SDK subsystem + UI feature module sharing one name |
| **Site / UI domain** | A branded build that composes a subset of subsystems. There are eight |
| **Bookmark** | A published cause or statement the user chose to keep, independently of signing. Cause bookmarks are cached locally and, with a connected wallet, stored in the `bookmarked-causes` mutable ref (public). Statement bookmarks use the separate `bookmarks` ref (statement CIDs). Unpublished cause drafts stay device-local. Never mix the two lists. User-facing verbs: bookmark / remove bookmark — never "save to device" or "delete cause" |
| **Cause board** | The organizer publication at `/cause/:owner/:slug`: title, summary, ordered planks, bridges, pledges, and a **fundable-projects board** as the centerpiece. Code still says *roster* (`causestarter.roster`, `rosterCid`). Never say "roster" in UI copy. Not a dashboard. Leftover **cause page** is fine. See [cause-page-not-a-club.md](./product/cause-page-not-a-club.md). |
| **Dashboard** / **my board** | A person's explicitly configured **fundable-projects board** in Commonality: included statements plus optional filters such as geography. It is independent of the statements the person signs. The first implementation is wallet-scoped in device storage, not a publication. See [role-centric-ui.md](./product/role-centric-ui.md). |
| **Cause page** | Leftover synonym for **cause board** (the organizer publication). Prefer **cause board** in new copy. |
| **Natural cause** | A cause playing the “this camp’s position” parent role in a [bridge cluster](./product/bridge-causes.md). Usually someone else’s publication; may be a **stand-in cause** the mediator wrote because that camp had no cause yet. |
| **Stand-in cause** | A mediator-authored natural parent: a thin roster the mediator thinks the other camp believes, published under the mediator’s key and labeled as such. Not a modified cause (there is no prior parent to sliver). See [the-other-cause.md](/docs/founder/the-other-cause.md). |
| **Modified cause** | A mediator-authored cause: wording the mediator thinks signers of a given natural cause might also accept, without feeling misrepresented. Usually a topical sliver, not a full rewrite of the parent. |
| **Bridge cause** | A mediator-authored cause whose featured planks are meant to be implied (plank-to-plank) by each modified cause in the cluster. |
| **Bridge** | One topic, sealed: camps (natural and modified statements), one common-ground statement, and an author. Included by content id, never by “latest.” |
| **Bridge set** | A sealed grid of bridges (columns) and camps (rows). The author is the mediator. Modified platforms and the shared platform are rows of the grid, not separate boards. Replaces the old bridge cluster as the published object. |

| **Bridge set** | Proposed ([bridge-sets.md](./product/bridge-sets.md)): a sealed list of bridges, each pinned to an exact version, with camps defined once and a camp mapping per bridge. Shown as a grid of topics × camps. One author's arrangement, not a catalogue of everyone's bridges. |

---

## Part 2 — Known drift

Places where the same concept currently wears several names, or one name covers several
concepts. Ranked roughly by how much confusion each causes.

**Adam ruled 2026-08-14** on items 1–4 below (marked **Ruled**). Sweep scope: UI copy,
end-user docs, and SDK/UI identifiers. Contract and event names are unchanged.

### 1. "Support" means two unrelated things — *the worst one*

- In Conceptspace, **support** means *agreeing with a statement*, and costs nothing:
  `DirectSupport` event, `IndirectSupporter`, `getUserIndirectSupport`.
- In LazyGiving and Content Funding, **supporter** means *someone who gave money*:
  "supporters pledge", the default receipt tier is literally named `$25 Supporter`.

These are disjoint meanings in the same product, and a "supporter count" is ambiguous
without knowing which module you're in. **Ruled (2026-08-14):** *support / supporter* means the belief sense only — it's baked
into the onchain event name and it's what Tally's headline numbers are about. Money-side
copy and identifiers now say **contributor**. Swept: `noteSupporterCount` →
`noteContributorCount`, `supporterCount` → `contributorCount`, the default receipt tier
`$25 Supporter` → `$25 Contributor`, and all money-sense UI and end-user-doc copy.

### 2. One act, four names: belief / direct support / signing / endorsement

A user asserting agreement with a statement is called:

- **belief** in the contract and the SDK (`setBelief`, `beliefState`, `foldUserBeliefs`)
- **DirectSupport** in the emitted event
- **signing** in the UI and in `signer-profiles` ("signers", "sign this statement")
- **endorsement** in a handful of UI strings

The SDK even has the comment `signers (believers)`, which is the drift made visible.
`beliefState` genuinely carries information the others don't (believes / disbelieves /
no opinion), so this isn't purely redundant — but three words for the *believes* case is
two too many. **Ruled (2026-08-14):** *sign / signer* is the user-facing word (it's what Tally is
about); *belief state* is the technical name for the tri-state value; *endorsement* is
retired. The onchain `DirectSupport` event name is frozen by
[contract versioning](./tech/contract-versioning.md) and stays as-is.

A useful sub-distinction fell out of the sweep and is now load-bearing: a **signer**
signed *this exact statement*; a **supporter** is the union of direct signers and
indirect supporters reached through the implication graph. So a chip rendering
`believerCount` says "signer", and `SupportMetrics` totals say "supporter". Where copy
said "endorsement" it now says **vouch** — the word the buttons already used.

### 3. "Pledge" means two different things

- In the contracts and SDK, a **pledge** is a *recurring standing order*
  (`RecurringPledges`, `StandingPledgeCreated`).
- In UI copy, "supporters pledge" and "back a project with a refundable pledge" mean a
  *one-off contribution*.

**Ruled (2026-08-14):** *pledge* always means the recurring thing; one-off money is a
**contribution**. Swept in UI copy and in the end-user docs where both senses collided
on the same page. **Deliberately not swept:** the assurance-contract prose in
`docs/end-user/commonality/vision-and-strategy/hard-to-stop/credible-threat.md` and
neighbours, where "pledge" carries the ordinary-English conditional-promise sense
("pledges are binding but refundable") and no recurring sense appears nearby. Rewriting
those to "contribution" would cost more in prose quality than it buys in precision.
Revisit if a recurring-pledge concept ever lands on those pages.

### 4. Six words for "person who gave money"

Current counts in `ui/src`: supporters (118), contributors (95), donors (34), backers
(6), funders (7). Plus `Contribution.participant`, whose doc comment says "Address of
the buyer".

**Ruled (2026-08-14):** **contributor** for someone who funded a project pre-success;
**donor** for someone making a retroactive donation (this distinction is real and worth
keeping). *supporter* (money sense), *backer*, *funder*, *participant*, and *buyer* are
retired as synonyms. `Contribution.participant`, `Refund.participant`, and
`ContributorStats.participant` are now `.contributor`; the raw decoded-event field stays
`participant` because that is the ABI arg name.

### 5a. Bare “cause” names three things — *swept in copy 2026-08-24*

- Ordinary English: the worldly goal.
- Glossary Part 1: a **statement** used as a funding anchor (a *role*).
- Commonality: the organizer **roster** — now called **cause board** in
  user-facing copy (leftover **cause page** is fine). Identifiers and
  `/cause/:owner/:slug` may lag.

Keep “cause” for the first two. Do not call the publication a dashboard.
A cause board may cover multiple causes. Does not reverse ADR 0009. See
[cause-page-not-a-club.md](./product/cause-page-not-a-club.md).

### 5. Portal → cause board → fundable-projects board (*copy swept 2026-08-24*)

Adam ruled 2026-06-12: **cause board** for the fundable-projects list in
user-facing copy; code kept `fundingportal*`. **Superseded 2026-08-24:**
that list is the **fundable-projects board**; **cause board** is the
organizer publication. Code identifiers, routes, and directories still
lag (`fundingportal*`, `/portal/:statementCid`). Leftover “funding portal”
in older docs is unfinished, not a third noun. See
[cause-page-not-a-club.md](./product/cause-page-not-a-club.md).

### 6. Smaller ones

- **Campaign** — retired 2026-08-14. `campaignHeading`/`createCampaignLabel`/
  `emptyCampaignState` became `contractsHeading`/`createContractLabel`/
  `emptyContractsState`; the SDK doc comments now say "funding round".
- **Marketplace** survives in `Project.marketplaceAddress` after the retroactive-funding
  redesign made receipts non-transferable. Check whether the field still means anything.
- **Earmark** is used ~35 times with no definition anywhere. Either define it here or
  fold it into *contribution to a cause*.
- **Contract directory names** don't match subsystem names: `individual-projects/` holds
  LazyGiving, `statements/` holds Beliefs + Implications (Conceptspace),
  `alignment-attestations/` backs `fundingportals`. Cosmetic, but it breaks the
  four-layer isomorphism that improves this codebase's legibility.

---

## Part 3 — Rules of thumb

1. **The onchain event name is frozen.** Events are a versioned public API; renaming one
   means a `V2` event and dual handlers. So when an event name and a better word
   disagree, the *word* wins everywhere above the contract, and the event keeps its name.
2. **User-facing copy is where a rename actually pays.** Identifiers can lag; two words
   in front of a user is a real cost.
3. **A distinction worth a second word must be worth explaining.** Contribution vs.
   retroactive donation earns its keep. Supporter vs. backer does not.
