# Developer documentation

Useful files to read:
  - [Top-level README](/README.md)
  - [Local development instructions](/workflow/local-development.md) (coding, building, deployment, testing)
  - [Deployment instructions for testnet/mainnet](/workflow/deployment.md)
  - [Technical architecture](/docs/dev/architecture.md)
  - [Trust config is chain-scoped](/docs/dev/chain-scoped-trust-config.md) — read before touching trusted-source config or debugging a suspiciously-zero aggregate
  - code-level READMEs in each package (`hardhat/`, `sdk/`, `ui/`, etc.)
  - [specs/tech/subsystems/](/specs/tech/subsystems/) for your subsystem

## Feedback loops (AKA tests)

- `verifier-run automated.lint` (or `npm run lint`) to run various linters and record the result
- `verifier-run automated.build` (or `npm run build`) to make sure everything builds and type-checks and record the result
- `verifier-run automated.test-fast` (or `npm run test:fast`) to run the fast suite (docs inventory, SDK unit tests, Hardhat tests, integration-test harness unit tests, and UI Vitest; no Docker/indexer/Playwright)
- `verifier-run automated.test-full` (or `npm run test`) to run the full suite (takes many minutes!)
- `npm run test:seed:implication-regression --workspace=fake-data-generation` after editing curated seed statements or proliferation variants. This checks the saved implication-attester decision corpus against the current statement IDs and text. If it fails because statements changed, run `npm run gen:seed:implications:verify --workspace=fake-data-generation -- --review-output fake-data-generation/output/seed-implication-review.json` to produce the focused packet of only new/changed implication pairs that need human review. See [fake-data-generation/README.md](/fake-data-generation/README.md#pre-generated-seed-implication-decisions).

Note that the build and tests are run by the Git pre-commit hook, and the whole thing takes a few minutes to run, so if you're ready to commit and the only thing left to do is run the build and the tests, it's okay to just attempt to commit and make sure it goes through; no need to run the whole test suite only to have it run again when you commit immediately afterward.

## Verifier report / operational health checks

The project has a verifier workspace in [`/verifier`](/verifier/README.md). If asked in English how things stand, whether recent changes are ok, or whether a milestone is ready, do not ask the operator to remember a command. Run `npm run verifier:stand` (stored evidence, no model), `npm run verifier:work` (affected cheap checks), or `npm run verifier:prepare -- <milestone>` (campaign preview). There is no `root` check. If asked for a **verifier report** of one check, run `npm run verifier:report -- <checkId>` (default `facet.functionality`). If asked to **run the verifier** in the idempotent/due-only sense, run `npm run verifier:run` (`verifier-scheduler`); LLM leaves stay `manual`. To have *this chat* perform an LLM-judgment check and store it as a real result, follow `npm run verifier:llm -- --list` / `--dump-prompt` / `--response-file`. To force a specific check, use `verifier-run <checkId>` or `npm run verifier:functionality`, `verifier:docs`, `verifier:product`, `verifier:security`. `npm run verifier:fast` reruns the cheap required leaves before rolling up `validation.pr`. If the scheduler is supervised continuously, install an external cron heartbeat using `npm run verifier:heartbeat`.

The project `.envrc` sets `VERIFIER_WORKSPACE=verifier` so `--workspace` is automatic from the repo root.

**Branch structure:** See [workflow/branching.md](/workflow/branching.md). Briefly: work on feature branches; commits directly on `dev` or `master` are blocked by hooks. Feature-branch commits run the quick suite. Release is a fast-forward of `master` to `dev` (`scripts/promote-dev-to-master.sh`).

## LSP (Language Server Protocol)

This project has LSP infrastructure set up for the pi coding agent (`pi-lsp-extension`):
- **TypeScript** — Root `tsconfig.json` is a single include-based TypeScript program over the package source globs (no root project references and no `"composite"` convention). The UI package has its own `ui/tsconfig*.json` split for app/node builds.
- **Solidity** — `@nomicfoundation/solidity-language-server` configured in `.pi-lsp.json`; `.sol` extension mapping added to `pi-lsp-extension`'s language map.
- `.pi-lsp.json` configures the Solidity server and enables eager startup for both TypeScript and Solidity.

When adding new workspace packages, add the package to the root `package.json` workspaces and add its source globs to the root `tsconfig.json` `include` list if it should be part of the repo-wide TypeScript feedback loop. When a new language needs LSP support, both the language map (`pi-lsp-extension/src/shared/language-map.ts` in the global npm install) and `.pi-lsp.json` may need updating.
