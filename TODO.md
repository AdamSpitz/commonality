# To Do

This is the project's inbox; use this for tasks that might be suitable for an LLM to do.

If you have stuff that needs human attention, you can put it in [Adam's inbox](/inbox.md) instead.

Commonality also keeps its own product/architecture backlog in [`commonality-ui/TODO.md`](./commonality-ui/TODO.md) (open incompleteness allowed at merge). Prefer filing Commonality-specific follow-ups there when they are package-local; use this root list for cross-cutting work or items that should be visible to any LLM picking up the project inbox.

Civility still has a product gap between the copy and the screens. The details are in [`civility/TODO.md`](./civility/TODO.md). Content-funding follow-ups that are not Civility-specific are in [`content-funding/TODO.md`](./content-funding/TODO.md).

When an item from this page is done and no longer needs an LLM implementor's attention, don't mark it "done", just delete it. I don't want this file to get cluttered with already-completed items.

Less-urgent parked notes live in [`someday-maybe.md`](./someday-maybe.md). Do not promote them unless Adam asks.

Fake data / seed content is a **standing plan**, not a pile of one-shots: read [`fake-data-generation/PLAN.md`](fake-data-generation/PLAN.md) and do the next unchecked item there (tiny UI world vs real statements vs stress traffic). Do not invent a parallel seed pipeline.

Getting **testnet to a two-person shared lab** is also a standing plan, not a pile of one-shots: read [`workflow/testnet-working-plan.md`](workflow/testnet-working-plan.md) and do the next unchecked item there. Do not mix that with mass fake activity or mainnet.

----

- Remove Civility and Common Sense Majority from `*.testnet.commonality.works` (decided in [testnet-and-mainnet.md](testnet-and-mainnet.md); the mainnet routes are already gone). Covers the `wrangler.testnet.toml` routes and `IPNS_*` vars, the slug map in `ui-gateway.mjs`, the testnet `CORS_ALLOWED_ORIGINS` in [testnet-render-env.md](workflow/testnet-render-env.md), `DOMAIN_SLUGS` in `scripts/setup-env.sh`, the IPNS secrets in `.github/DEPLOYMENT_SECRETS.md`, the list in `workflow/AUTOMATED_DEPLOYMENT.md`, the gateway README table, and the `common-sense-politics` verifier's `testnet.json`. Civility can go now (it is on `civility.works`). CSM has to wait until it has its own domain. Redeploy the testnet worker and delete the DNS records afterward; that is Adam's step.

- Make the switch from testnet to mainnet safe for anyone holding old links. Projects, pledges, and other onchain items from testnet will not exist on mainnet. Not-found pages for onchain items should say the item may have been a testnet item and link to the testnet site. Anything the UI saves in the browser (drafts, cached ids, recent items) should be kept separate per chain, so testnet leftovers never show up against mainnet contracts.

- After mainnet launches, keep testnet running and monitored. Verticals that are not ready for mainnet still use it. Keep the testnet verifier checks and paging on, and budget for running two sets of backend services.

- Verify that the operator hide list covers every project discovery and funding screen before mainnet. Exercise a blocklist update against an already-open site and an indexer client with previously synced events. Decide how those clients should refresh their copies and document how the operator verifies a takedown.

- Add payment-token guardian setup to the deployment runbook and admin handoff. Appoint the guardian on `PaymentTokenRegistry` before transferring ownership to the timelock, then verify that the configured guardian can disallow a token immediately. Coordinate this with the [governance deployment checklist](workflow/security-recoverability.md).

- Consider making a plain wallet just another kind of beneficiary, so every project uses the one claim path (`BeneficiaryAssuranceContract`, which reads the registry's current payout address at claim time) and `FixedControllerFactory`/`FixedControllerAssuranceContract` can go. Two paths is how the frozen-payout audit finding happened. The registry would need to treat a wallet id as verified from the start with itself as payout; decide whether a wallet may rotate (that would also give stolen-key recovery to wallet projects). Work-item scoping already does this via `walletWorkBeneficiary`. This changes how money flows, so it needs its own security review.

- Write `scripts/deploy-mainnet.sh` so a mainnet UI release pins each build, sets the ENS contenthash to that `ipfs://<cid>`, and updates the matching `commonality.works` DNSLink TXT record to the same CID. Decided in [ADR 0029](specs/decisions/0029-mainnet-works-dnslink.md); do not CNAME to `eth.limo` and do not add mainnet IPNS. Model it on `deploy-testnet.sh`, but leave the script unrun against mainnet. Do not deploy contracts, Render, or the live zone as part of writing it.

- Rewrite [`specs/product/ui-domains.md`](specs/product/ui-domains.md) so Commonality is the founder-first experience (organize a cause, enroll people, fund the work), not the retired umbrella landing that sent newcomers to LazyGiving/Tally. Keep the sibling sites as tools/verticals. Check [`specs/tech/ui-domains.md`](specs/tech/ui-domains.md), glossary, and README for the same stale “movement site / choose a product site next” framing. The old landing and `/participate` are gone.

- Before a sponsorship tank holds real ETH, set the allowed wallet code hashes to the Base Account and the local test wallet, and redeploy the tanks. The contracts now reserve the maximum cost at validation, allow only an approved wallet code hash, let the owner withdraw surplus that is not part of any sponsor balance, and let a statement signup be released or replaced only while the current sponsor's tank is empty. A per-wallet cap is the abuse budget, not a per-person limit. The exact cap still needs a real measurement.

- Before production, run the sponsored-gas balance invariant against a real v0.6 EntryPoint and extend the real v0.7 test to cover surplus withdrawal and a skipped settlement callback. The v0.7 test already covers multiple sponsors and operations, failed execution, unused-gas penalties, and a deposit top-up between bundles. Confirm the wallet code-hash policy pins trusted execution for the actual Base Account deployment, including its implementation if the account is upgradeable. See [ADR 0032](specs/decisions/0032-sponsored-gas-postop-buffer.md).

- Before rolling the simplified assurance and delegation contracts onto Base Sepolia, inventory projects, notes, and recurring pledges on the old addresses and confirm how their holders can still claim, refund, revoke, or cancel them. Coordinate the new contract addresses and start blocks with the SDK, indexer, and UI because the new ABIs drop legacy methods and events.

- Fix beat-memory so following an X beat does not break [X's restricted-use rules](https://docs.x.com/developer-terms/restricted-use-cases). Aggregate discourse memory is allowed. A durable identifiable record of a user's politics is not. Today every observation stores `sourceAuthors`, the extractor is told to use account reputation and known positions, and source management writes a lasting `BeatSourceAssessment` per author. Keep what the job needs: recent posts long enough to interpret a thread or a callback, then drop the user id, username, and other linkable identifiers. Discourse memory must not name a user. These limits apply to X API content; organization sites, vote records, and Commonality's own indexer are outside them. See [beat agents](specs/tech/subsystems/content-funding/noninflammatory-content/beat-agents.md). Skip this if beat agents will not ship.

- Boot the local stack and get the nightly deep cadence green. `scripts/verifier-nightly-deep-cadence.sh` already exists; a local-stack failure exits the job red even when testnet is fine. `verifier/PLAN.md` says a broken local stack is a bug, not a skip. Do not treat the 2026-11-11 leaf inventory as current — look at the tree.
