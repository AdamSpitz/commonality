# Commonality verifier workspace

We wrote an external harness called `verifier` (it's a separate standalone npm package called `@adamspitz/verifier`) meant to be used to run various "checks" on a project. This directory is the "verifier workspace" for using that harness on the Commonality project.

For more info:
  - [reminder for myself of what this is and how it's designed and how to use it](./FOR-MYSELF.md)
  - [how to run it](./HOW-TO-RUN-IT.md)
  - [why it's built this way](./DESIGN.md)
  - [improvement backlog](./PLAN.md)
  - see the `using-verifier` AI skill for the underlying harness model
  - see the `*.def.json` files under [`checks/`](./checks/) for the source of truth regarding how particular checks work.

## Short list of most common things you might want to do

- Ask in English. The agent should run `npm run verifier:stand` for a stored-evidence answer, `npm run verifier:work` for checks affected by the current diff, or `npm run verifier:prepare -- <milestone>` before a campaign. Those commands are tools, not something to memorize.
- `npm run verifier:web` — the same dashboard in the browser (http://127.0.0.1:4777): search, richer report rendering, multi-select reruns, live reload when results change. Shares the filter with the TUI.
- `npm run verifier:tree` — TUI. The default **Leaf checks** tab is a flat list of every leaf check (failing first, then code-changed-since-run, then never-run, then passing), so one broken subcheck doesn't paint a whole rollup red. Press `f` to narrow that list by concern ("what am I worried about?"), part ("contracts, UI, indexer…"), and more. The panel explains the highlighted filter; the filter sticks across launches. The **All checks** tab still shows the full DAG. There is no `root` check.
- Check definitions declare `concern`, `part`, `subsystem`, `environment`, `intelligence`, and `briefing`. Allowed values and what they mean are in [`check-tags.json`](./check-tags.json). Name each check as a short question that fits under its concern's question (coverage: "Does every site have checks?"), and start its description with what it looks at and what makes it fail, in plain words. `concern: rollup` marks a supervisor fold; those stay out of the leaf list.
