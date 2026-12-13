# Needs attention — Adam's inbox

Note that [TODO.md](/TODO.md) is the project's inbox; use that one for tasks that might be suitable for an LLM to do. This file is Adam's inbox; it's for stuff that needs his attention. AIs can put stuff in here if they want.

When an item from this page is done and no longer needs my attention, don't mark it "done", just delete it. I don't want this file to get cluttered with already-completed items.

Also, don't let any of the items get too long; usually there's a separate .md file somewhere (e.g. in the specs directory) that is a better place to keep the details. This file is meant to be a list of concise to-do items, so that I can look over it and decide what to do next; it's not a long-term home for any of this info.

---

<!-- backlog-reminder -->
> **Standing reminder:** the one-shot backlog lives in [`TODO.md`](/TODO.md).
> When it has accumulated items, consider having an LLM work through it.
> The `meta.backlog-reminder` verifier check guards that this reminder stays present.

## Main list

- Deploy Render `commonality-platform-api` so public browser routes allow any origin. Do not add `civility.works` to `CORS_ALLOWED_ORIGINS`; that list now gates `/onramp/*` only. A restart does not ship the code.

- Replace/scopedown external account tokens: Cloudflare scoped DNS token instead of global key; Render/Pinata scoped as narrowly as possible; OpenRouter spend limit.

- Create the 2-of-3 Safe for the contract-admin role (hardware wallet + phone + offline backup) and record its address in `deployments/operator-addresses.env`. Only remaining human step from the 2026-07-27 governance decision. Contract/ops work is blocked on it: [security-recoverability.md](workflow/security-recoverability.md#decision-adam-2026-07-27).

- Revisit the prospective-round claim model — it confused me, which is a bad sign. Questions are in [materialization.md § Open question](specs/tech/subsystems/content-funding/materialization.md#open-question-is-the-claim-model-too-confusing).

- Archive availability is the live storage risk: pointers-only removed the de-facto Postgres backup, so old calldata has to stay readable at the RPC. Chain/store swaps are parked in [someday-maybe.md](someday-maybe.md).

- Gas sponsorship, after Privy removal (ADR 0021): redeploy v0.6 tank faces to Base Sepolia, confirm Onramp + the same Base Account, then the live contribute/refund walk and cap retune. [wallet-without-privy-plan.md](./specs/tech/wallet-without-privy-plan.md), [sponsored-gas-live-trace.md](workflow/sponsored-gas-live-trace.md).

- Cloudflare leftovers on the shared lab: `/cause-assist` is missing from the live Worker, and DNSLink is only partial (`./scripts/setup-testnet-naming.sh --dns`). Zone, operator token, and the service gateway are done. [testnet-prep.md](testnet-prep.md).

- When releasing the Aligning and Conceptspace retirement, redeploy the UI gateway routes and review the old DNS, ENS, and redirect records so retired hostnames stop serving stale bundles. The checked-in uber release manifest records the previous publish. Regenerate it with the next uber release.

## Held — tell me if these should go

- Claim links for wallet-less donors: hosted vs self-hosted Linkdrop relay. [bridges.md](specs/tech/bridges.md#the-one-real-open-decision-hosted-vs-self-hosted-relay).

- Before adopting CADC: one real Paytrie round trip, and send [loon-email-draft.md](spikes/cad-stablecoins/loon-email-draft.md). [Spike README](spikes/cad-stablecoins/README.md).

## Before mainnet

The consolidated list lives in [workflow/milestones.md](workflow/milestones.md#4-mainnet-ready).
