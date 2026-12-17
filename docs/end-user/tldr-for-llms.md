# TL;DR for LLMs

A consolidated orientation across the key ideas behind Commonality, written for an AI assistant that wants a fast picture of the whole system without reading every doc. Each entry maps to a full page in [shared/key-ideas/](shared/key-ideas/README.md). For human users, prefer the full pages — they're written in plain language and are short.

Each entry follows the same shape:
- **What it is** — one or two lines.
- **When a user encounters it** — UI surfaces or moments in the user's flow where this concept becomes load-bearing.
- **What they might want help with** — typical assistant tasks around this concept.

## Early uses and public-good fit

[Full page](commonality/vision-and-strategy/why-its-better/what-its-better-for.md)

- **What it is:** Early priorities are shared infrastructure for overlapping network-society populations, specific organic coalitions, and content scoped to individual bridges. The broader seven-category framework explains fit rather than equal launch priority.
- **When a user encounters it:** Choosing an initial use case, proposing a bridge, or explaining a collection of independently supportable bridges.
- **What they might want help with:** Finding a concrete shared deliverable; presenting independently supportable bridges as a collection; distinguishing proposed agreement, actual endorsement, and willingness to fund work. Support for one bridge does not endorse the collection, and respectful communication does not guarantee agreement.

## Cooperation without a shared platform

[Full page](commonality/vision-and-strategy/why-its-better/cooperation-without-a-shared-platform.md)

- **What it is:** Separately fundable undertakings let people cooperate for different reasons without agreeing on a whole platform. Each project can draw on a different collection of contributors; their union across projects is not support for the combined package. Distinct from unbundling organizational jobs.
- **When a user encounters it:** Explaining organic coalitions, funding alongside political opponents, or deciding whether a bridge needs an explicit agreement.
- **What they might want help with:** Distinguishing support for specific work from broader endorsement; keeping unrelated disagreements outside the transaction; recognizing when implementation conflicts still need resolution. Optional contribution motivations are a proposal, not a documented existing feature, and cannot add financial conditions.

## Why benefits fail to become incentives

[Full page](commonality/vision-and-strategy/why-its-better/why-benefits-fail-to-become-incentives.md)

- **What it is:** A strategy catalogue of why dispersed beneficiaries cannot reward better decisions. Two breaks come before ordinary commissioning: a desired kind of value may never have been imagined as fundable or given a concrete funding destination; and many contributors may need to fund qualifying work from many independent producers, without choosing all recipients in advance. Shared funding purposes connect both sides, with explicit criteria, actual money, and allocation decisions.
- **When a user encounters it:** Evaluating a cause, or explaining why a kind of writing lacks a reward.
- **What they might want help with:** Turning a vague wish into a fundable opportunity; distinguishing support for a producer from funding a kind of value; identifying whose choice changes and why. A pool does not guarantee payment to every qualifying submission, and evidence of work is not proof of its benefit. Examples beyond content are possible extensions, not implemented verification capabilities. Synthetic scenarios that would illustrate those breaks live in `fake-data-generation/incentive-demonstrations.md`, not on this page.

## Commonality API map (jobs → SDK / HTTP)

[Full page](/docs/end-user/commonality/for-llms.md)

- **What it is:** Task index for agents: which `@commonality/sdk` subpath (including IPFS upload/fetch) and which HTTP services (cause-assist, implication attester, nudgers) implement each job. Points at generated TypeDoc under `/api-docs/sdk/` rather than restating signatures. Documents the repo MCP (`mcp/`).
- **When a user encounters it:** `/docs/for-llms`, or when an assistant is about to call the protocol instead of driving the UI.
- **What they might want help with:** Uploading a statement to IPFS; signing; reading a cause ref; talking to an attester without treating it as platform truth.

## Commonality (you landed on a cause page)

[Full page](/docs/end-user/commonality/index.md)

- **What it is:** The spoken newcomer briefing. A cause board is a bulletin board of crowdfundable projects (Kickstarter-style refunds if the goal is missed), plus two twists: [delegate](shared/key-ideas/delegation.md) so you don't watch the board, and a **Not yet reimbursed** tab so you fund proven work instead of pitches. Almost everyone arrives via a circulated URL, not a catalog. Causes are ordinary-language statements; the board is a mix, not a club. Jobs are separable: pledge, scout/direct initial funding, recognize or reimburse proven work, start a project, vouch, optionally sign. Money, judgment, trust, distribution, and execution need not come from one organization. After signing, Commonality **home** is a personal fundable-projects board (including implied statements).
- **When a user encounters it:** In-app `/docs`, or when they ask what this cause page is; returning users on Commonality `/`.
- **What they might want help with:** What they can do without joining; how projects get on the list; pledging vs signing; when to start their own page vs using this one; finding “my” projects vs an organizer’s mix. Next objections: [faq.md](/docs/end-user/commonality/faq.md). Eye-roll “support a cause” objections: [why-this-isnt-lame.md](/docs/end-user/commonality/why-this-isnt-lame.md).

## Commonality FAQ (objections, not a second tutorial)

[Full page](/docs/end-user/commonality/faq.md)

- **What it is:** Short answers to the questions after the spoken pitch: what a cause/statement is, what signing does (including implied statements), how trust-filtered vouches populate the board, forking a mix, refunds, no grant officer, wording.
- **When a user encounters it:** `/docs/faq`, or when they ask one of those questions after the landing briefing.
- **What they might want help with:** Signing vs pledging; why a new board isn’t empty; why they see (or don’t see) a project; implication vs direct support.

## Why this isn’t lame

[Full page](/docs/end-user/commonality/why-this-isnt-lame.md)

- **What it is:** Objection-handling for people who roll their eyes at “support a cause”: no black-box charity, no sucker-risk, no pitch-betting, no manifesto, judgment as a job, wording fights don’t kill funding.
- **When a user encounters it:** `/docs/why-this-isnt-lame`, or when they say this sounds like a movement/org they don’t want to join.
- **What they might want help with:** Why delegation to a person isn’t charity; why retroactive funding is the easy path; why they can ignore three of five statements.

## Do the part you’d do anyway (jobs, not an org)

[Full page](/docs/end-user/commonality/the-jobs.md)

- **What it is:** The everyday pitch for Commonality / Commonality. Cooperate on agreement; split the work into jobs people would already take (money, prospective scouting, retrospective evaluation/reimbursement, work, trust, wording); remove the extra job each role used to demand. Not “join a movement.” It is the user-facing form of “unbundle the organization”: one exceptional contribution is enough; a capital holder need not supply mission and talent, and an expert need not be wealthy.
- **When a user encounters it:** Commonality landing, empty states on cause/project/statement pages, `/docs/the-jobs`.
- **What they might want help with:** Which job to take; why they don’t need a committee, grant officer, or matching manifesto; how delegation / refundable pledges / retroactive funding / bridges / reusing statements unblock the matching “ugh.”

## Commonality role guides (choose one capacity)

[Role guide hub](/docs/end-user/commonality/roles/index.md)

- **What it is:** Sendable landing pages for six independently recruitable capacities: capital, prospective scouting/allocation, retrospective evaluation, execution, trust/distribution, and organizing. Each page explicitly says which other jobs the person does not have to accept and explains how their contribution makes those jobs easier to recruit. A whale can provide capital without founding an organization; an expert can supply judgment without being wealthy; a builder can execute without owning fundraising.
- **When a user encounters it:** `/docs/roles`, from the Commonality pitch, jobs catalog, FAQ, or start-a-cause guide; especially when an organizer is making a narrow ask of a prospective participant.
- **What they might want help with:** Choosing the smallest honest role; sending the matching guide; explaining the flywheel from pledges to projects to vouches to reimbursement; separating alignment judgment, prospective selection, and retrospective success evaluation.

## Statements and the implication graph

[Full page](/docs/end-user/tally/statements-and-implication-graph.md)

- **What it is:** Users express what they care about by signing statements (free-text). The implication graph is a system of "S1 implies S2" relationships (generated by AI services) that connects related statements automatically. Together, these form the backbone of how supply (projects) meets demand (donors) without centralized coordination.
- **When a user encounters it:** When signing a statement, when viewing a fundable-projects board, when seeing supporter counts, when understanding why a particular project appeared in their feed.
- **What they might want help with:** Writing or finding a statement that expresses what they care about; understanding why certain projects show up in their fundable-projects board; understanding the supporter count on a statement page.

## Propose a project for an organization

[Full page](/docs/end-user/lazyGiving/propose-a-project.md)

- **What it is:** A third party opens an unaffiliated funding project whose payout is the controller of a public identity (MVP: a website). Alignment is per project/statement, never “the org aligns with the cause.” The proposer cannot take the money.
- **When a user encounters it:** **Propose a project** (`/projects/new`, optional `?beneficiary=`), **Propose a project for this cause** (`?statement=`), reuse suggestions for existing projects, community-created / not-affiliated copy, beneficiary restrict/reopen/disavow on the claim UI.
- **What they might want help with:** Choosing reuse vs a new project; retrying a failed create or attest; explaining that claiming or withdrawing is not endorsement; restricting future proposals or disavowing one project without rewriting escrow.

## Assurance contracts

[Full page](/docs/end-user/lazyGiving/assurance-contracts.md)

- **What it is:** A pledge toward a goal that refunds if the goal isn't met. Eliminates the free-rider problem — nobody risks being the sucker who pays when others don't.
- **When a user encounters it:** When pledging to fund a project, when seeing a project's funding progress, when understanding why their pledge was refunded.
- **What they might want help with:** Understanding whether their money is at risk; understanding the refund conditions; deciding whether to pledge.

## Delegation

[Full page](shared/key-ideas/delegation.md)

- **What it is:** A donor contributes funds but lets someone they trust decide where those funds go. Revocable anytime (for unspent funds). One hop: a delegate cannot pass spending authority onward to someone else; they can only suggest another delegate, and only the donor can make that change.
- **When a user encounters it:** When pledging funds and choosing a delegate, when becoming a delegate, when reviewing a delegate's track record.
- **What they might want help with:** Choosing a delegate; understanding what control they retain; understanding how to revoke delegation; setting up as a delegate.

## Retroactive funding

[Full page](/docs/end-user/lazyGiving/retroactive-funding.md)

- **What it is:** Funding projects that have already delivered results, rather than betting on proposals. Later donors contribute to a reimbursement waterfall that returns early contributors' money pro-rata, capped at exactly what each person contributed. Scouts build a public track record and can reuse reimbursed funds on the next project; receipts are recognition records, not tradable assets.
- **When a user encounters it:** When deciding whether to fund a project that already has results; when considering being an early backer; when seeing the "early believers" on a project's leaderboard.
- **What they might want help with:** Understanding how retroactive funding works; understanding how early contributors get reimbursed at cost; deciding whether to fund retroactively or early.

## Success vouches and the Successful projects page

[Full page](/docs/end-user/lazyGiving/retroactive-funding.md)

- **What it is:** A second attestation type on Commonality, parallel to alignment vouches. An *alignment* vouch says a project is *trying* to serve a cause; a *success* vouch says it *delivered*. Both anchor to the same cause statement and ride the same trust graph + implication propagation. The **Successful projects** view on a fundable-projects board shows projects that (a) the viewer's trust network has vouched as successful and (b) still have donation receipts outstanding — a call-to-action queue for retroactive funders, not an official "this succeeded" pronouncement. It is the primary surface for donors who want to support proven work without predicting winners or detecting scams in advance.
- **When a user encounters it:** When viewing a fundable-projects board's Successful tab; when deciding which proven projects' early contributors to reimburse; when vouching that a project delivered (the mirror of vouching for alignment); when reading a "vouched successful" section on a LazyGiving project page.
- **What they might want help with:** Understanding the difference between aligned and successful; understanding that the page reflects others' vouches (trust-filtered), not a platform verdict; finding proven projects with outstanding reimbursements to fund; donating to close a project's reimbursement loop; posting a success vouch for a project they believe delivered; registering disagreement with a vouch ("I don't agree this delivered") by downgrading trust in whoever vouched — the consequence of a bad success vouch is reputational, not financial.

## Credible threats

[Full page](/docs/end-user/lazyGiving/credible-threats.md)

- **What it is:** The visible existence of locked pledges changes the game even if the money is never spent. Distinct from "pledges refund if not met" — this is about the *strategic* effect of publicly demonstrating that a community *could* fund something.
- **When a user encounters it:** When seeing a standby assurance contract; when understanding why a government or institution changed its behavior in response to pledges; when considering a conditional pledge.
- **What they might want help with:** Understanding how a credible threat differs from a regular assurance contract; understanding why the money might never need to be spent.

## Content funding

[Full page](/docs/end-user/content-funding/content-funding.md)

- **What it is:** LazyGiving (assurance contracts) pointed at social-media content. A creator groups pieces of content (tweets, YouTube videos, Substack posts) into a contract with a funding goal; contributors contribute toward the items they value; funds release only if the goal is met, else everyone is refunded. A content contract *is* a LazyGiving project. Creators claim their channel by posting a verification code from the account; third parties can start a contract for an unclaimed channel, but funds wait for the creator. Via Aligning, cause pools (optionally using AI evaluators) can fund whole *kinds* of content — the engine behind funding noninflammatory/insightful/etc. content.
- **When a user encounters it:** When pledging toward a specific piece of content; when grouping content into a contract and setting a goal; when claiming a channel as a creator; when browsing a content-focused fundable-projects board.
- **What they might want help with:** Claiming their channel; setting up a contract and funding goal; understanding the pledge-and-refund mechanism; finding content to fund; understanding how cause pools fund kinds of content.

## Trust networks

[Full page](shared/key-ideas/trust-networks.md)

- **What it is:** Each user chooses who they trust. The system follows trust transitively (if you trust A and A trusts B, you see B's endorsements). This is how the system filters noise and surfaces relevant information without central gatekeepers.
- **When a user encounters it:** When choosing who to trust in settings; when seeing project endorsements in their fundable-projects board; when understanding why certain projects or content appear (or don't appear) in their feed.
- **What they might want help with:** Setting up their trust network; understanding why they're seeing (or not seeing) certain endorsements; understanding how trust chains work; using **Downtrust** to register disagreement with a vouch (alignment *or* success) by decreasing/zeroing trust in whoever made it — a first-class action aimed at the voucher, the symmetric counterpart to vouching.

## How actions compound

[Full page](/docs/end-user/commonality/how-actions-compound.md)

- **What it is:** Each individual action on the platform doesn't just benefit the person taking it — it makes the system work better for everyone else. The cumulative effect is a funding ecosystem that gets faster, smarter, and more efficient over time.
- **When a user encounters it:** When onboarding; when deciding whether to participate; when trying to explain the system to someone else.
- **What they might want help with:** Understanding the bigger picture; seeing how their small action fits into the ecosystem; articulating the value of the system to others.
