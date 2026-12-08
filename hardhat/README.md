# Commonality smart contracts

This is a single hardhat project containing contracts for several logical subsystems: `statements/` (Beliefs, Implications), `individual-projects/` (assurance contracts and primary market), `content-funding/`, `delegation/` (DelegatableNotes, RecurringPledges, NoteIntent), `alignment-attestations/`, `published-data/`, `nudger/`, `subjectiv/`, and `utils/`. Someday it might make sense to split these into separate projects, but for now one project is simpler.

## Deployment/security notes

- Use `../scripts/deploy-contracts.sh <network>` for operator deployments. It runs the incremental deployment script, reusing on-chain contracts when the recorded `deployments/<network>.contracts-manifest.json` fingerprint still matches the current bytecode/ABI/constructor arguments. Commit the manifest together with `deployments/<network>.env`; without it, the next run must conservatively redeploy.
- Settlement tokens must be vetted, standard ERC-20s: no fee-on-transfer behavior, no rebasing, no callbacks, and standard `transfer`/`transferFrom` semantics. `PaymentTokenRegistry` controls which tokens projects and content campaigns may choose; each campaign uses one immutable settlement token.
- Before production deployment, configure `CreatorAssuranceContractFactory.setThirdPartyMinPurchaseFor` to a meaningful economic amount in each allowed token's own base units. Tokens without an override use `thirdPartyMinPurchase`; its constructor default is deliberately only a placeholder for local/test deployments.
- Third-party content-funding contracts are bounded by `thirdPartyMaxDuration` (default: 14 days) and their success is gated until the channel creator has taken control and the veto window has expired (default: 7 days). Creation rejects deadlines that leave no possible success timestamp under the current veto duration. Later control or an increased veto duration can still leave a round unable to succeed; contributors can refund at failure. UI/docs should explain that third-party funding can collect purchases before then, but cannot finalize/withdraw until the creator's veto opportunity has elapsed.
- Third-party content conditions expire at the funding deadline unless success was locked before then, including when fully funded. A newly controlled channel needs a deadline beyond its veto window to succeed; otherwise contributors refund and the content ids can be released. Substack creator content uses publication/slug ids, matching prospective rounds.
- Prospective content rounds resolve the current channel payout for `claim()`/`refuse()` through `IdentityHeldProceeds`; they do not freeze the creation wallet. `withdraw()` reverts.
- Both paymaster versions cap maximum fees at 100 gwei and priority fees at 2 gwei. Tanks debit the full maximum cost during validation; unused gas becomes owner-withdrawable surplus rather than a sponsor refund. Sponsorship requires an owner-allowed wallet code hash. The real EntryPoint bundle checks for both faces are already in the Hardhat suite; do not treat them as an open to-do. Setting the real code hashes, and measuring a production gas budget, are operator steps before a tank holds ETH, not missing tests. Paymaster owners can manage their separate stake but cannot withdraw sponsor balances; deposit rebalancing returns funds only to the bound vault.

## Contract test coverage status

The Hardhat suite is intentionally broad enough to count as the project's routine smart-contract safety backstop. It covers the major deployed subsystems and the historical security/edge-case regressions:

- statements and belief graph: `Beliefs.test.js`, `Implications.test.js`, `TrustRegistry.test.js`, `MutableRefUpdater.test.js`
- assurance/project funding: `AssuranceContracts.test.js`, `AssuranceContractProperties.test.js`, `PremintingERC1155.test.js`
- reimbursement pools: `ReimbursementPoolsModel.test.js` compares an exact rational oracle with the lazy integer model. `ReimbursementPools.test.js` compares Solidity against both models and covers lifecycle guards, sponsored refunds, effective expiry, SDK event replay and holder-independent purchase gas. Delegated-note purchase tests cover retained fractions through splits and principal redemption. See the [living spec](../specs/tech/subsystems/lazyGiving/reimbursement-pools.md#executable-models).
- content funding and creator/channel controls: `ContentFunding.test.js`, `ProspectiveContentFunding.test.js`, `BeneficiaryVerifier.test.js`
- delegation/notes/recurring pledges: `DelegatableNotes.*.test.js`, `NoteIntent.test.js`, `RecurringPledges.test.js`
- alignment attestations: `AlignmentAttestations.test.js`
- cross-cutting security regressions: `SecurityRegression.test.js`

Verifier visibility: `automated.hardhat-contracts` runs the full Hardhat suite directly, `review.security.slither` runs Slither static analysis, and `facet.security` rolls those together with the contract security review/testnet contract smoke. `verifier-run automated.test-fast` also includes `verifier-run automated.test-full-hardhat`, so a future LLM should not treat “add basic Hardhat coverage” as an open gap unless a specific uncovered contract path is identified.

The advisory Solidity coverage baseline and prioritized gaps are recorded in [`workflow/contract-coverage-baseline.md`](../workflow/contract-coverage-baseline.md). Regenerate the detailed report with `npm run hardhat:coverage`; it is intentionally not a threshold gate. Do not chase 100%, and do not add tests whose only purpose is to move that number. A coverage run can fail five known cases because the tool rewrites the contracts before running them (`AA33` on the real EntryPoint bundles, and a size check against inflated bytecode). Those cases pass under `npm run hardhat:test:raw`. Do not mark them expected, skip them, or loosen the assertions so the coverage command looks green. The rule is next to the tests and in the baseline.

## Dev stuff you can do:

    npm run build
    npm run test
