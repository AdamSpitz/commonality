# AGENTS.md

## Get acquainted with the project

Please read the project's README.md. Follow the role-based guidance links there for your task. Do NOT broadly explore specs/ — most of it won't be relevant to you.

## Avoid jargon

Avoid jargon when talking to the user.

## Local data

It is fine to wipe local dev data (`./scripts/data.sh --wipe`) unless the user explicitly says otherwise. Local chain state, Ponder DB, and IPFS data are all ephemeral by design.

## Shell commands

Prefer writing scripts to files and executing them over inline multi-line -e strings.
Avoid heredocs or embedded newlines in shell commands.
Write temporary debug scripts to `tmp/` and clean them up when done.

## Diagnostics

Avoid `lens_diagnostics mode=full` unless you specifically need a project-wide scan; it can hang or report stale cache noise. Prefer bounded `lsp_diagnostics` on touched files plus the relevant workspace typecheck/tests.

## Branching and PRs

Read `workflow/branching.md` before working with branches or creating PRs. Key points:
- Always compare to `dev`, not `master`
- Stay on the current working branch. Do not open a new branch per task unless there is a really good reason to keep the work separate.
- Feature PRs target `dev`; release is `scripts/promote-dev-to-master.sh` (fast-forward `master` to `dev`), not a GitHub PR
