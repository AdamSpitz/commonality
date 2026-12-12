# Commonality

Commonality is a system for decentralized crowdfunding of public goods: people can fund projects aligned with shared values without needing a central organization to coordinate them. See [What is Commonality?](./specs/README.md#what-is-commonality) for the product overview.

  - [Current focus](./focus.md) — the one or two kinds of work we are concentrating on right now (not a to-do list)
  - [AI continuity notes](./CONTINUITY.md)
  - [Fake / seed data plan](./fake-data-generation/PLAN.md) — tiny local world vs real Conceptspace statements vs mass fake activity; **next step for a fresh LLM**
  - [To-do list](./TODO.md) — where LLMs file new one-shot tasks.
  - [Needs attention](./inbox.md) — Adam's inbox for stuff that needs his attention.
  - [Someday / maybe](./someday-maybe.md) — parked notes, not a backlog.
  - [Verifier workspace](./verifier/README.md): current report on what's working. LLM “human tester” leaves are **manual**; if Adam asks you (the chat LLM) to run one, follow [Run an LLM-judgment check from this chat](./verifier/HOW-TO-RUN-IT.md#run-an-llm-judgment-check-from-this-chat) — do not spawn `pi` / OpenRouter.
  - [Testing inventory](./workflow/testing-inventory.md): map of conventional tests, verifier coverage, and remaining testing gaps
  - [Milestones](./workflow/milestones.md) — the ladder (testnet lab → testnet simulations → outside review → mainnet), current position, and the consolidated before-mainnet list. Summary: [project status](./workflow/project-status.md); see also [MVP](./specs/product/mvp.md)
  - Product boundaries and external verticals: [product UI domains](./specs/product/ui-domains.md).
  - Technical domain composition and live route ownership: [technical UI domains](./specs/tech/ui-domains.md) and the actual domain manifests under [`ui/src/domains/`](./ui/src/domains/).
  - **Commonality** (SPA in [`ui/src/commonality/`](./ui/src/commonality/), `VITE_DOMAIN=commonality`; glue/backlog [`commonality-ui/`](./commonality-ui/), [`commonality-ui/TODO.md`](./commonality-ui/TODO.md)): founder-first core domain (eventual primary entry; Tally / LazyGiving / etc. de-emphasized as tools). Included in `./scripts/services.sh --start` and `./scripts/deploy-commonality.sh`. Local start currently publishes **only** the Commonality IPFS bundle (`LOCAL_UI_DOMAINS`; restore all UIs with `LOCAL_UI_DOMAINS=all` — see [local development](./workflow/local-development.md)). LLM helpers: [`cause-assist/`](./cause-assist/). Protocol MCP: [`mcp/`](./mcp/). **Drive the UI in a browser:** [Agent / browser automation](./commonality-ui/README.md#agent--browser-automation) (`dev-browser` CLI is always available; Playwright MCP is the Grok tool to install so a fresh chat sees browser tools). Agent job map: [`docs/end-user/commonality/for-llms.md`](./docs/end-user/commonality/for-llms.md).
  - [Glossary](./specs/glossary.md) — the project's ubiquitous language. Read before naming anything; it also lists the known terminology drift.
  - [Architecture Decision Records](./specs/decisions/README.md) — immutable log of *why* consequential decisions were made (and what was rejected). Grep before reversing something that looks wrong.
  - [Role-based guidance](./workflow/roles/README.md) on what docs to read:
    - [founder](./workflow/roles/founder.md)
    - [product manager](./workflow/roles/product-manager.md)
    - [tech lead](./workflow/roles/tech-lead.md)
    - [developer](./workflow/roles/developer.md)
    - [end-user documentation writer](./specs/user-docs.md)
    - [end user](./workflow/roles/end-user.md)
  - [Reviews](./workflow/reviews/README.md)
  - [Marketing](./specs/product/marketing/README.md)
