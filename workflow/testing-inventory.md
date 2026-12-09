# Testing inventory

This is a quick map of the testing and verification layers that already exist in Commonality, plus the main gaps that still need attention. It is intended as an orientation aid before adding more tests or asking an LLM to do manual validation.

## Fast local feedback loops

Run these from the repository root:

- `verifier-run automated.lint` (alias: `npm run lint`) — workspace linting, including Solidity checks via the Hardhat workspace.
- `verifier-run automated.build` (alias: `npm run build`) — workspace builds/type-checking through Turbo.
- `verifier-run automated.test-fast` (alias: `npm run test:fast`) — the default cheap confidence loop: docs inventory, SDK tests, Hardhat tests, integration-test harness unit tests, and UI Vitest.
- `verifier-run automated.test-full` (alias: `npm run test`) — the fuller conventional suite: SDK, Hardhat, integration tests, and UI tests.
- `npm run verifier:fast` / `npm run verifier:report` — verifier-oriented PR/status loops.

The root `package.json` is the source of truth for exact script composition.

## Conventional automated tests by area

Approximate test-file inventory as of 2026-06-22, excluding generated `dist/` and `node_modules/`:

| Area | Main command(s) | Test files | What it mostly covers |
| --- | --- | ---: | --- |
| `hardhat` | `verifier-run automated.test-full-hardhat` (alias: `npm run hardhat:test`) | 21 | Contract behavior, accounting, deadlines/refunds/withdrawals, security edge cases. |
| `sdk` | `verifier-run automated.test-full-sdk` (alias: `npm run sdk:test`) | 17 | Client-side folding, query/write helpers, event-cache behavior, SDK invariants. |
| `integration-tests` | `verifier-run automated.test-full-integration`, `verifier-run automated.integration-tests-harness` | 27 | Local end-to-end contract + indexer + SDK flows, plus harness unit tests. |
| `ui` Vitest | `verifier-run automated.ui-vitest` (alias: `npm run ui:test:vitest`) | 103 | React components/pages, domain route/link smoke, wallet/UI state, copy/affordance regressions. |
| `ui` Playwright | `verifier-run automated.ui-e2e` (alias: `npm run ui:test:e2e`) | 13 specs | Browser journeys against local services, including cross-domain and IPFS-domain artifact smoke. |
| AI/service workspaces | workspace `test` scripts | 50+ combined | Service routes, fixture handling, prompt/evaluator helpers, config parsing, publisher/finder/nudger behavior. |
| `fake-data-generation` | seed regression scripts | 2 | Seed worker-output and implication-decision regression fixtures. |
| Docs inventory | `npm run check:docs-inventory` | script check | Required newcomer docs and key references. |

Most TypeScript workspaces also expose `typecheck`, `build`, and `lint` scripts for narrower debugging.

## Verifier coverage

The verifier workspace adds a retained, dashboard-oriented layer on top of conventional tests:

- 108 check definitions under `verifier/checks/`.
- 71 project-specific checker scripts under `verifier/checks/`.
- Facets: functionality, docs, product, security, plus verifier-health meta checks.
- Guarded deep checks for fresh seeded stacks, restart consistency, IPFS artifacts, deployed testnet, and mutating testnet canaries.
- Known-bad fixtures/checks that prove several verifier leaves reject intentionally bad inputs.
- Manual/LLM validation roster in `verifier/coverage/validation-roster.json` and launch-confidence coverage mapping in `verifier/coverage/testing-plan-items.json` (testing philosophy and validation-pass runbook in `verifier/DESIGN.md`).

Use `npm run verifier:tree`, `npm run verifier:report`, and `verifier/PLAN.md` when deciding which verifier gap to close next.

## What is already notably covered

- Contract-level accounting and boundary behavior is better covered than most UI workflows. `security.contract-invariants` includes a seeded conservation fuzz. `review.security.contract-audit` is the spec-aware LLM audit (manual). `review.security.contract-intent` infers author intent from the contracts alone and must not read the specs. `testnet.bytecode-match` compares deployed runtime bytecode to this tree. Slither is pinned and must agree across two runs.
- SDK folding/idempotency and malformed event-cache handling have explicit tests/checks.
- UI has broad component/page coverage and a smaller number of Playwright journeys.
- Domain link/route smoke coverage exists, including deployable artifact/deep-link checks.
- Several AI-service helpers and deterministic fixtures are tested; some prompt-injection and malformed-output paths already exist.
- The verifier has explicit checks for docs coherence, product judgment, security/static analysis, report currency, liveness, flakiness, and deep-stack freshness.

## Main remaining testing gaps

These match the open backlog in `TODO.md` and `verifier/coverage/validation-roster.json`:

1. **Whole-product E2E depth:** `stack.user-journeys` exists, but at least one journey should assert strict rendered-value equality against indexer data, and the named newcomer donor / CSM movement-to-action journeys are still missing.
2. **Operations/degradation canaries:** there are focused negative-path tests, but deliberate end-to-end dependency-failure coverage across IPFS, indexer, RPC, platform API, and wrong-chain state remains thin.
3. **Uniform AI-service fixture harness:** individual services have tests, but there is not yet one consistent cross-service fixture harness that proves schema validity, publication shape, and downstream discoverability without live model calls.
4. **Rendered-product judgment:** some product LLM checks still judge source/docs rather than rendered pages or screenshots. Founder-authored E2E leaves (`review.founder-e2e.*`) exist so Adam can describe a surface in his own words; they currently explore source, not a live browser session. `review.testnet-two-person-lab` is the live two-client overlay (chat-session dump-prompt). Deterministic `testnet.two-person-browser` drives two Chromium contexts on live Commonality and cause-assist atomize; signed UI connect is still Privy/MetaMask (headless uses lab keys via SDK when mutation is on).
5. **Performance beyond bundle size:** real latency/throughput/page-interactivity probes against a running stack remain a known gap.
6. **Adversarial contract paths before mainnet:** the internal auditor-shaped suite is done (conservation equations, seeded grammars, finding index, v0.6 paymaster parity, receipt clones). Plan: [contract-adversarial-plan.md](./contract-adversarial-plan.md). Do not add another contract-test campaign to chase the advisory coverage percentage, and do not silence the five known coverage-tool failures. A scoped external audit is still required before mainnet deposits. Do not start that audit from this item.
7. **Domain UI-state matrices:** LazyGiving, Aligning, Tally, Content Funding, Civility, CSM, and Conceptspace all have partial coverage; the remaining gaps are mostly end-user affordance/state matrices rather than core contract logic.

When adding new coverage, prefer extending the cheapest existing layer that proves the behavior before adding a new slow Playwright/verifier/LLM check.

## Advisory code-quality metrics (reports, not gates)

Separately from the pass/fail layers above, a set of **advisory** quality signals
exists. None of them gate commits, CI, or the verifier root — they surface
outliers to inform where to invest. The rationale (and why Gherkin/mutation
testing were rejected) is frozen in
[ADR 0002](../specs/decisions/0002-code-quality-metrics.md).

- **Contract coverage:** `npm run hardhat:coverage` (solidity-coverage). Run on
  demand; skips `contracts/test/` mocks. Not a threshold, and not a reason to
  write tests that only move the percentage. Five known failures under that
  command are the tool rewriting the contracts; they pass in `hardhat:test:raw`.
  See [contract-coverage-baseline.md](./contract-coverage-baseline.md). Do not
  mark them expected or loosen them.
- **Complexity / module size:** ESLint **warnings** repo-wide via the shared
  [`eslint.metrics.mjs`](../eslint.metrics.mjs) fragment. They show up in normal
  `npm run lint` output; no script enforces `--max-warnings`.
- **UI line/branch coverage:** verifier check `quality.line-coverage` (advisory
  child of `facet.functionality`).
- **Circular imports:** verifier check `quality.circular-deps` (advisory child of
  `facet.functionality`), scanning each workspace `src/` with madge.
