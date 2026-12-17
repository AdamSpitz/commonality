# Architecture Decision Records (ADRs)

An **immutable, append-only** log of consequential, non-obvious decisions and *why*
we made them — including the alternatives we rejected and what would make us revisit.

## Note on the (nearly) empty log

We adopted ADRs many months into the project, well after most of the big architectural
decisions had already been made and recorded in the mutable specs. So this directory is
**intentionally sparse** — it is not a sign that few decisions have been made. We did
**not** retroactively write ADRs for past decisions (see the forward-only rule below);
the log starts near-empty and grows only as *new* consequential decisions arise, or as
old ones get re-litigated enough to be worth freezing. An empty-looking directory here
is expected, not a gap to backfill.

## Why this exists (read this if you're a fresh LLM)

Specs under [`specs/`](../) describe *what the system should be*. They are mutable and
get rewritten to reflect current intent — which means they **erase the rationale** as
they change. Git records *what* changed but is poor at *why* and *what-was-rejected*.

ADRs fill that gap. Before you "fix" or reverse something that looks wrong, **grep this
directory** — the decision may have been made deliberately, with the alternative you're
about to propose already considered and rejected. That's the single question a fresh
instance most needs answered and can't get anywhere else.

## Rules

1. **Immutable.** Never edit the substance of an accepted ADR. To change a decision,
   write a *new* ADR and set the old one's status to `Superseded by NNNN`.
2. **One decision per file**, numbered `NNNN-kebab-title.md`, monotonically increasing.
3. **Only consequential, non-obvious decisions** — things a smart newcomer would
   plausibly want to reverse. "We use TypeScript" is not an ADR. "We run our own
   onchain paymaster instead of a vendor's" is.
4. **Forward-only by default.** We do not retroactively document old decisions as an
   archaeology project. Backfill *lazily*: when you notice a decision getting
   re-litigated, that's the signal to write the one ADR that stops it recurring.

## Process

1. Copy [`0000-template.md`](./0000-template.md) to the next number.
2. Fill it in. Keep it short — Context / Decision / Alternatives / Consequences.
3. Link the relevant spec to the ADR (a footer line in the spec), and the ADR back to
   the spec. The spec stays the living "what"; the ADR is the frozen "why".
4. Set `Status: Accepted` once ratified. Until then, `Proposed`.

## Index

| # | Title | Status |
| --- | --- | --- |
| [0001](./0001-custom-onchain-paymaster.md) | Custom onchain paymaster with per-creator gas tanks | Accepted (wallet provider superseded in part by 0021) |
| [0002](./0002-code-quality-metrics.md) | Code-quality metrics as advisory reports, not gates | Accepted |
| [0003](./0003-reimbursement-only-retroactive-funding.md) | Reimbursement-only retroactive funding | Accepted |
| [0004](./0004-user-publishes-displayable-data.md) | Users publish their own displayable data | Accepted |
| [0005](./0005-founder-first-verticals.md) | Founder-first: recruit vertical founders instead of operating generic sites | Accepted |
| [0006](./0006-shared-pointer-index.md) | Shared pointer-only index; founder-specific indexers are optional | Accepted |
| [0007](./0007-channel-bound-prospective-content-materialization.md) | Channel-bound prospective content materialization | Accepted |
| [0008](./0008-operated-surfaces-are-lenses.md) | Operated cause surfaces are lenses: render on demand, rank nothing | Accepted |
| [0009](./0009-causes-are-publications-over-statements.md) | Causes are publications over statements | Accepted |
| [0010](./0010-combinator-statements.md) | Combinator statements are the graph form of a promoted view | Accepted |
| [0011](./0011-organizer-contact-is-pull.md) | Organizer contact is pull, not a message hub | Accepted |
| [0012](./0012-mediator-is-an-address.md) | A mediator is an address; human and LLM are authors | Accepted |
| [0013](./0013-checkpointed-reimbursement-claim-tokens.md) | Checkpointed reimbursement claim tokens | Superseded by 0025 |
| [0014](./0014-no-operated-generic-explorer.md) | Commonality does not run a generic explorer | Accepted |
| [0015](./0015-per-project-beneficiary-proceeds.md) | Beneficiary proceeds stay in the project that raised them | Accepted; surplus split superseded by 0024 |
| [0024](./0024-refused-proceeds-return-to-each-payer.md) | Refused or unclaimed proceeds return to each payer | Accepted; leftover-principal consequence superseded by 0025 |
| [0025](./0025-reimbursement-pool-chain.md) | Reimbursement is a chain of face-value pools | Accepted; wording amended by 0034 |
| [0034](./0034-repayment-not-a-sale.md) | Describe repayment as repayment, not a sale | Accepted |
| [0026](./0026-preserve-fractional-reimbursement-through-forgo.md) | Preserve fractional reimbursement through forgo | Superseded by 0030 |
| [0027](./0027-terminal-failure-and-full-forgo.md) | Failure is terminal and full forgo removes all future exposure | Accepted; not implemented in contracts |
| [0028](./0028-reimbursement-payment-guards.md) | Reimbursement payments preserve the payer's intended rights | Accepted; not implemented in contracts |
| [0029](./0029-mainnet-works-dnslink.md) | Mainnet `commonality.works` follows DNSLink TXT records | Accepted |
| [0016](./0016-one-hop-delegation.md) | A delegated note has one delegate, and replacing that delegate mints a new note | Amended by 0031 |
| [0030](./0030-freeze-reimbursement-shares.md) | Freeze reimbursement shares at the first reimbursement | Accepted |
| [0031](./0031-notes-store-donor-and-delegate.md) | Notes store a donor and an optional delegate | Accepted |
| [0032](./0032-sponsored-gas-postop-buffer.md) | Sponsored-gas refunds overcharge a small buffer instead of using a settlement service | Accepted |
| [0017](./0017-spend-classification.md) | Delegated spends are classified, and only a current controller is unsuspicious | Superseded by 0033 for classification and flaggers |
| [0018](./0018-pledge-classification-before-first-note.md) | A standing pledge applies its fine list before the first note, and new delegations prefill a 72 hour wait | Superseded in part by 0033; 72 hour prefill remains |
| [0033](./0033-one-delay-per-note.md) | One delay per note | Accepted |
| [0019](./0019-beneficiary-scoped-work-identity.md) | Ordinary work identity belongs to its beneficiary | Accepted |
| [0020](./0020-work-requests-are-published-versions.md) | Work requests are published versions | Accepted |
| [0021](./0021-portable-wallets-not-privy.md) | Portable wallets (Base Account) instead of Privy | Accepted |
| [0022](./0022-statement-families.md) | Statement families describe generated statements, outside the core | Proposed |
| [0023](./0023-no-gasless-family-long-tail.md) | Do not gaslessly sponsor a statement family's long tail | Accepted |
| [0035](./0035-one-company-operates-reference-verticals.md) | One company operates the infrastructure and the reference verticals | Accepted |
