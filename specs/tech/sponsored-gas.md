# Sponsored gas / paymaster support for contributions

This is workstream #4 from [bridges.md](/specs/tech/bridges.md). It covers how a card-paying
("walletless") contributor signs the `buyERC1155` call from their own embedded wallet without
holding ETH and without ever seeing a gas prompt.

Scope note: gas sponsorship is decided **at the paymaster**, not inside the assurance/market
contract. `buyERC1155`/`refundERC1155` (see
[ERC1155PrimaryMarket.sol](/hardhat/contracts/individual-projects/ERC1155PrimaryMarket.sol)) do
not know or care whether gas was sponsored.

**Chosen direction:** a **custom onchain paymaster with per-creator gas tanks**, fundable by
anyone (creator, Commonality, or believers in the project), dog-fooding the donation ethos. This
promotes what an earlier draft called the "deferred end-state (B2)" to *the plan*. We're doing it
now while we're testnet-only with no users, so the contract isn't frozen.

## Terminology: who is who on a project

These four roles are different people unless the caller chooses to pass the same address twice.
Do not call the gas-tank key a creator, and do not use runner.

- **Deployer** = `msg.sender` on the factory. `ProjectCreated` indexes this account. The gas tank
  is keyed to the deployer, because that account just paid gas and can transact.
- **Project owner** = `owner`, the assurance contract's Ownable admin after creation. Not the
  payout address, and not the gas-tank key.
- **Recipient** = the wallet paid on success when there is no beneficiary id.
- **Beneficiary** = an identity id. Success pays that identity's current controller, not
  `recipient`.

A deployer may create a project for someone else. That does not enroll the project owner's tank.

## Decisions

### 1. Account model — EIP-4337, wallet-chosen (ADR 0021)

**Wallet: the user brings one** (Base Account first for passkey signup; ConnectKit for everyone
else). We do not pin an embedded-wallet vendor. Privy was the 2026-06-18 choice in ADR 0001; that
provider decision is superseded by [ADR 0021](/specs/decisions/0021-portable-wallets-not-privy.md).

**Account model: EIP-4337 smart accounts**, of whatever family the wallet deploys. Sponsorship is
ERC-7677 `paymasterService` on EIP-5792 `wallet_sendCalls`. Wallets without that capability pay
their own gas. Base Account uses EntryPoint v0.6; our tanks expose a v0.6 paymaster face on the
same pot as v0.7.

### 2. Bundler — Pimlico (working choice); paymaster — our own contract

Use a vendor bundler for mempool + bundling — **Pimlico** is the working choice: standards-pure
ERC-4337 with bring-your-own-paymaster as a first-class story, and trivially swappable since it
speaks vanilla 4337. (Alchemy / ZeroDev remain alternatives; see the comparison table below.) The
**paymaster is our own contract** (below), because the per-creator-tank / anyone-can-fund / dog-fooded design is
exactly the thing off-chain vendor paymasters can't express. Vendor paymasters do per-policy
balances on a dashboard; they don't do open onchain funding by arbitrary contributors.

#### Provider options — reference comparison

Historical comparison. **Current: portable wallet (Base Account + ConnectKit); our paymaster;**
the wallet's bundler submits UserOps. Pimlico is no longer the product bundler.

**Wallet (the user's account):**

| Provider | Strengths | Trade-offs |
| --- | --- | --- |
| **Base Account (Coinbase Smart Wallet)** | Passkey, portable across sites, ERC-7677, Base-native | Coinbase popup / key infra; EntryPoint v0.6 |
| **Injected EOA (MetaMask, Rabby, …)** | Users already have it | Usually no paymasterService; user pays tiny gas |
| **Privy (retired)** | Email login | Account not portable to separate-site verticals |

**Bundler / AA infra** (mempool + UserOp bundling):

| Vendor | Strengths | Trade-offs |
| --- | --- | --- |
| **Pimlico** | Standards-pure ERC-4337, **bring-your-own-paymaster is first-class** (matches our custom paymaster), easy to swap | Bundler-focused — we assemble more of the stack ourselves |
| **ZeroDev** | Strong smart-account SDK (Kernel), good **EIP-7702** support, custom-paymaster friendly | SDK is somewhat opinionated around their account |
| **Alchemy (Account Kit)** | Full-stack, excellent docs, RPC + bundler + paymaster in one | Steers toward *their* hosted paymaster — fights our "own paymaster" design |

**Account model** (cross-cutting):

- **EIP-4337** (smart accounts) — universally supported, what the paymaster below already assumes.
  Safe default.
- **EIP-7702** (EOA acts as smart account) — newer/lighter, but support is uneven; verify the chosen
  *wallet* provider supports it before betting on it.

**Chosen for now (Base + normies + own paymaster): Privy + Pimlico + EIP-4337** — Pimlico is most
neutral toward our custom paymaster and trivially swappable; Privy gives the best normie wallet UX
with key export. Still worth a hands-on spike of the Privy flow before mainnet, since the embedded
wallet is the piece users actually feel.

**Lock-in note.** What an embedded-wallet provider really sells is secure, *recoverable*,
non-custodial key management run as a 24/7 service (MPC/TSS or enclave-based), plus auth→wallet
binding and recovery — not the trivial parts (key generation, signing). The strategic risk is
portability, not monthly price: Privy advertises **key export**, so users aren't stranded if we
leave. Preserve that property in any integration (don't build flows that assume keys can never
leave Privy), and re-confirm export works as part of the pre-mainnet spike.

### 3. Sponsorship policy — *who* and *which projects*

**Which actions.** Sponsor only contribution/refund-path calls, enforced by the paymaster checking
the UserOp's call target + selector:

- `buyERC1155` (the contribution)
- the USDC `approve`/allowance call, if the flow needs one
- `refundERC1155` (a normie must not need ETH to get their money back)
- the ERC-1155 `setApprovalForAll(market, true)` call needed before refunding, unless the refund
  contract flow changes. Current `refundERC1155(holder, ...)` pulls receipts from `holder` with
  `safeBatchTransferFrom(holder, address(this), ...)`, so the assurance contract must be approved as
  an ERC-1155 operator before the refund transaction can succeed.

Sponsor only **embedded-wallet (card) contributors**; native crypto users already hold ETH.

**Statement signatures are a separate tank.** `StatementGasTank` pays gas only for `Beliefs.setBelief` / `setBeliefsInBatch` where every stance is `believes` and every statement id is enrolled to the same sponsor as the anchor statement id carried in `paymasterData`. The SDK attaches the ERC-7677 URL only on that eligible path (`believeStatement` / `setBeliefsBatch`); disbelief, no-opinion, mixed batches, unenrolled statements, and roster publication stay unsponsored. Anyone may fund a sponsor's tank. The sponsor enrolls statement ids with `enroll` or `enrollMany(bytes32[])` (chunk large sets so one transaction stays under the block gas limit). Commonality does not fund these tanks either. Disbelief and no-opinion are not sponsored, so a tank cannot be drained by signing against the statement. The per-wallet wei cap is the spam backstop, because a signature does not move USDC. Contribution tanks and statement tanks do not share a balance.

Statement tanks and deployer tanks charge each operation's **quoted EntryPoint maximum during validation**, even if execution fails or the real fee is lower. That guess reserves the sponsor balance and wallet quota before another operation in the same bundle validates. The wallet cap remains based on the maximum. The settlement service credits the unused amount to the original sponsor once the EntryPoint records the final charge. See [Sponsored-gas refund settlement service](#sponsored-gas-refund-settlement-service). A sponsor may release a statement. Anyone may attach an unattached statement. Someone else may replace a sponsor only when that sponsor's tank is empty. Sponsorship accepts only wallet code hashes the tank owner has allowed. Per-wallet caps do not prevent repeated support signatures or Sybil wallets from consuming a tank.

**Which projects — per-creator gas tanks.** A creator has a persistent ETH tank usable across
**all** their projects. A project is *enrolled* to a creator's tank; sponsorship for a `buyERC1155`
against that project draws from the creator's tank. Because tanks are per-creator and persistent,
there is no per-project "leftover reclaim" problem — unused balance simply rolls into the creator's
next project.

Funding a tank is **non-refundable for v1** (it's a donation to that creator's accessibility), but
the accounting (`tankBalance[creator]` plus the shared EntryPoint deposit) is structured so a
governed withdraw path could be *added* later without migration if non-refundability proves to
deter funding. We start strict because it's simpler and safer, and because per-transaction gas is a
fraction of a cent — seeding a tank with a few cents at a time and letting the dust be lost when a
project wraps is a perfectly acceptable model. Anyone may fund any creator's tank: the creator
themselves, or supporters who believe in Commonality / a cause.

**One pot per tank type across EntryPoint versions (Adam, 2026-11-02).** Base Account uses
EntryPoint v0.6; Kernel / tests use v0.7. Funders call `fundTank` on the vault. Each EntryPoint
version is a paymaster adapter on even footing. Accounting (`tankBalance`) stays on the vault.
EntryPoint requires a paymaster deposit *before* validation, so `fundTank` (and `addPaymasterFace` /
`replenishFaceDeposits`) tops each face up to `faceDepositFloor`. Validation does not move ETH.
See [wallet-without-privy-plan.md](./wallet-without-privy-plan.md) Phase 3b.

**Commonality (Adam) will NOT be the initial funder — intended posture, not a contract rule.** A
creator who wants their project to be gasless for contributors funds their own tank; this holds even
for early users. The `fundTank(creator)` mechanism is permissionless and Commonality *could* fund a
tank, but the deliberate choice is not to, so that gas sponsorship never becomes a channel through
which the operator is picking which projects to subsidize (an operator-conduct / political-funding /
sanctions-facilitation surface — see [operator-posture.md](/specs/product/legal/operator-posture.md)
and [multiple-providers.md](/specs/product/legal/multiple-providers.md)). This is a reminder to
ourselves, not enforced onchain, and can be revisited deliberately; it is not binding.

### 4. Budget caps and rate limits

The per-creator tank balance is the primary cap — sponsorship stops when a creator's tank is empty.
On top of that, in the paymaster:

- **Per-wallet cap** — N sponsored ops (or X gas) per wallet per window. Backstop against one wallet
  draining a tank.
- **Minimum-contribution check** — only sponsor a `buyERC1155` whose USDC value clears a floor, so
  an attacker can't drain a tank via many dust contributions paying per-tx overhead.

(A *per-session cap* tying sponsorship to a Commonality-signed contribution session was considered
but **deferred** — it requires a backend co-signature in `paymasterAndData`, which is the gated-tank
mode below. v1 is **open-with-caps**: the two onchain caps above plus tank balance, no off-chain
session dependency.)

`buyERC1155` is partly self-protecting: to get sponsored gas you must actually transfer USDC into
the contract, so spam is bounded by the attacker's own USDC outlay.

**Values: configurable params with conservative placeholder defaults for v1.** The two caps are
owner-settable storage params, seeded with conservative testnet placeholders, so the *mechanism*
ships now and the *numbers* are tuned after measuring full UserOp overhead (account validation +
paymaster + execution) under real Base fee conditions before mainnet. Do not treat the placeholders
as production constants.

### Base Sepolia gas measurements, 2026-06-14

Measured with `hardhat/scripts/measure-primary-market-gas.js` against the deployed Base Sepolia
contracts in `deployments/base-sepolia.env`, using the test payment token (`USDZZZ`). The script
creates a temporary project, mints test payment tokens, buys one ERC-1155 receipt, waits for the
project to fail, approves the receipt transfer back to the assurance contract, and refunds.

Actual gas used in the successful run:

| Operation | Gas used |
| --- | ---: |
| Create temporary measurement project | 3,598,571 |
| Test payment-token mint setup | 33,559 |
| ERC-20 `approve(assuranceContract, amount)` | 45,921 |
| `buyERC1155` | 127,370 |
| ERC-1155 `setApprovalForAll(assuranceContract, true)` for refund | 46,161 |
| `refundERC1155` | 88,575 |

At current gas/ETH prices, creating a project is a few cents, and each within-project action is a fraction of a cent. Very manageable.

Implications for sponsorship budgeting:

- First-time contribution flow, if a separate ERC-20 approval is needed: about **173k gas** for
  `approve + buyERC1155`, before EIP-4337 account/paymaster overhead.
- Refund flow, if ERC-1155 operator approval is not already set: about **135k gas** for
  `setApprovalForAll + refundERC1155`, before EIP-4337 account/paymaster overhead.
- Contract-call gas is small enough that the remaining cap decision is mostly economic/product:
  choose how many failed attempts or low-value attempts a creator tank should tolerate.
- Do not hard-code these as mainnet/Base production constants without remeasuring after any contract
  change and after choosing the account-abstraction provider, because UserOp validation/execution
  overhead is provider/account-model dependent.

### Base Account (Coinbase Smart Wallet) calldata spike, 2026-11-01

Local-owner run of `hardhat/scripts/spike-base-account-calldata.mjs` using viem
`toCoinbaseSmartAccount({ version: '1.1' })` against Base Sepolia RPC. Same account
contract as Base Account; not a real passkey wallet, so this does **not** prove that
the Coinbase popup honors a third-party `paymasterService` URL.

| Question | Result |
| --- | --- |
| EntryPoint | **v0.6** (`0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789`). Factory `0xba5ed110efdba3d005bfc882d75358acbbb85842`. |
| Single call | `execute(address,uint256,bytes)` selector `0xb61d27f6` (SimpleAccount-shaped). |
| Atomic batch | `executeBatch((address target,uint256 value,bytes data)[])` selector `0x34fcd5be`. |
| Pimlico for this path | Not required to *encode* UserOps. Production Base Account uses the wallet's bundler. Pimlico still used for Kernel/Privy tests until Privy is removed. |
| `wallet_getCapabilities` (real Base Account, 2026-11-01, `spikes/base-account-paymaster`) | **Base Sepolia `0x14a34`:** `paymasterService.supported: true`, `atomicBatch.supported: true`, `atomic.status: "supported"`, plus `auxiliaryFunds` and `dataSuffix`. Same paymaster/atomic flags on Base mainnet `0x2105` and several other chains. Not yet captured for MetaMask/Rabby. |
| Third-party paymaster URL | **HTTPS validation confirmed; successful sponsorship still unverified.** Real Base Account `wallet_sendCalls` with `paymasterService.url = http://127.0.0.1:4177/paymaster` failed in `keys.coinbase.com` with `Paymaster URL must be a valid HTTPS URL`. The local HTTP echo never received a POST. This proves URL validation, not that the wallet/bundler accepts our paymaster. Complete a sponsored operation through the HTTPS endpoint after redeployment. |

Phase 3 therefore needs **v0.6 tank variants** (plan 3b) plus the batch decoder (3a).
Ask Adam before choosing two contracts per tank type vs split funding.

### 5. Abuse monitoring — verifier check

Add a verifier check (skill: using-verifier) covering: tank drain rate vs. expected, ratio of
sponsored ops to completed on-ramp purchases (divergence ⇒ bypassing the on-ramp coupling),
per-wallet anomalies (repeated failures, wallets hitting caps).

## Implementation status

As of 2026-06-14, the provider-independent `DeployerGasTank` foundation has been implemented as a
Hardhat contract spike:

- Contract: [`hardhat/contracts/sponsored-gas/DeployerGasTank.sol`](/hardhat/contracts/sponsored-gas/DeployerGasTank.sol)
- Test harness: [`hardhat/contracts/test/MockEntryPoint.sol`](/hardhat/contracts/test/MockEntryPoint.sol)
- Tests: [`hardhat/test/DeployerGasTank.test.js`](/hardhat/test/DeployerGasTank.test.js)
- Dependency added: `@account-abstraction/contracts` EntryPoint v0.7 interfaces/base paymaster.

Implemented and tested:

- per-creator `tankBalance` accounting;
- anyone-can-fund `fundTank(creator)` with ETH forwarded into the shared EntryPoint deposit;
- creator self-enrollment via `enroll(project)`, owner replacement of a squat, and factory `enrollFor` during creation;
- configurable per-wallet sponsored-wei cap/window;
- validation against enrolled project + tank balance + wallet cap;
- configurable minimum contribution floor for sponsored `buyERC1155` calls;
- refund settlement using the final EntryPoint charge;
- SimpleAccount, Coinbase Smart Wallet / Base Account (`executeBatch((address,uint256,bytes)[])`), and Kernel calldata decoding for `execute` and `executeBatch`;
- sponsorship allowlist for `buyERC1155`, `refundERC1155`, settlement-token `approve(project, amount)`,
  and ERC-1155 `setApprovalForAll(project, true)`;
- incremental deployment-script wiring for `DeployerGasTank` and local mock EntryPoint deployment;
- guarded verifier check for deployed sponsored-gas paymaster/EntryPoint config and bytecode.

Not done yet / not production-ready:

- **Privy+Pimlico calldata decoding — bug found and FIXED (2026-07-14).** The decoder originally
  targeted the **Kernel v2** ABI, but Privy on react-auth v3 + EntryPoint v0.7 uses **Kernel v3 /
  ERC-7579** (`execute(bytes32,bytes)` = `0xe9ae5c53`), so every real UserOp would have reverted
  `UnsupportedAccountCall`. The decoder was rewritten for ERC-7579 (CallType-branched single/batch,
  packed single `executionCalldata`, ABI-encoded batch `Execution[]`) and unit-tested with generated
  v3 calldata. Confirmed against real permissionless Kernel v3 output (the stack Privy wraps) via
  [hardhat/scripts/confirm-kernel-v3-calldata.mjs](/hardhat/scripts/confirm-kernel-v3-calldata.mjs) —
  byte-for-byte match, no `executeUserOp` wrapper. An on-chain browser-login trace remains an optional
  final belt-and-suspenders check. Full record:
  [workflow/sponsored-gas-live-trace.md](/workflow/sponsored-gas-live-trace.md).
- **Mainnet cap tuning.** Placeholder configurable caps exist, but production values still need real
  UserOp overhead measurements.
- **Deployment/wiring.** The incremental deployment script can deploy `DeployerGasTank`, optionally
  deploy `GasTankFunder` once WETH/router env is provided, and write paymaster/funder config to env
  files. `DeployerGasTank` is deployed on Base Sepolia and a guarded verifier check verifies the
  configured paymaster and EntryPoint bytecode/read-only config. The platform API now exposes an
  ERC-7677-compatible `/sponsored-gas/paymaster` endpoint for Privy/Pimlico. It infers the sponsored
  project and returns the custom `DeployerGasTank` with that project as `paymasterData`. On 2026-07-31
  the endpoint source was extended to validate Kernel v3 atomic batches, including approval + primary
  action agreement. That endpoint is live, the UI/SDK batches first-time approval + contribution and
  approval + refund (`cef4af18`), LazyGiving testnet UI was republished 2026-08-13, and a Base Sepolia
  creator tank is enrolled/funded (project `0x0b34E11c5A014C77b3b61E9e8b94609D8598FF93`, 0.002 ETH).
  The onchain paymaster still rejects a standalone approval UserOp as a free tank-drain vector. The
  remaining live trace needs an interactive Privy email login. `GasTankFunder` swap infrastructure is a separate optional adapter and does not
  block direct ETH tank funding or the sponsored UserOp path.
- **`GasTankFunder`.** Implemented as a Uniswap-v3-compatible USDC→WETH→ETH adapter with focused
  mock-router tests; deployment is optional in the incremental script and gated on swap infra env.
- **Gated/session mode.** Still deferred.

## Contracts to write / finish

### `DeployerGasTank` (EIP-4337 paymaster)

- One ETH deposit at the EntryPoint (all tanks share it physically; per-deployer split is internal
  accounting).
- `tankBalance[deployer]` and `deployerOf[project]` (enrollment) — both in the paymaster's **own
  storage**, so reads stay within ERC-7562 validation storage rules.
- `fundTank(deployer) payable` — anyone deposits ETH; forwards to the EntryPoint deposit, credits
  `tankBalance[deployer]`.
- `enroll(project)` — manual binding. The first caller binds the project to their own tank. The
  project owner may later replace that binding with themselves. A non-owner cannot. Binding still
  cannot debit another deployer's balance.
- `enrollFor(deployer, project)` — creation-time binding. Only an authorized project factory may
  call it. It does not require the deployer to own the project. It overwrites a squat, including one
  placed on a predicted CREATE address before the creation transaction. `ProjectFactory` and
  `CreatorAssuranceContractFactory` call it with `msg.sender` in the same transaction as deployment.
  The tank owner authorizes those factories, and each factory owner points `deployerGasTank` at the
  vault. A zero tank address skips the call so unwired factories still create projects.
  - Optional convenience (deferred): a keeper that mirrors `ProjectCreated` into the paymaster's
    storage so enrollment is automatic. Not needed for v1, because creation already enrolls the
    deployer.
- `validatePaymasterUserOp`: read the project address from `paymasterAndData`, verify the UserOp
  callData targets that project's `buy`/`refundERC1155`, verify enrollment + tank balance + caps —
  all from own storage + calldata (no external-contract storage reads at validation time).
  - **Calldata decoding — pin one account type.** In ERC-4337 `userOp.callData` calls the *smart
    account's* `execute`/`executeBatch`, with the real `buyERC1155`/`refundERC1155` call wrapped
    inside. The paymaster must decode that wrapper to extract the inner target + selector, and the
    wrapper encoding is account-implementation-specific. **For v1 we standardize on Kernel**, the
    Privy smart-wallet implementation selected for Commonality. `DeployerGasTank` decodes Kernel's
    expected `execute(address,uint256,bytes,uint8)` and `executeBatch((address,uint256,bytes)[])`
    formats, while retaining SimpleAccount support for local/reference tests. The remaining spike
    obligation is to compare this against a real Privy+Pimlico UserOp trace before production use.
- Settle the quote from the final EntryPoint charge.
- **Open-with-caps for v1.** Optional future lever: per-tank "gated" mode requiring a Commonality
  session co-signature in `paymasterAndData` (a light anti-abuse gate, no custody). Deferred.

### `GasTankFunder` (USDC → ETH swap adapter)

Lets USDC fund an (ETH) gas tank — the concrete first instance of a pattern we'll need broadly
under the USDC-only plan ("gather USDC, then do something else with it").

- `fundTankWithUSDC(creator, usdcAmount, minEthOut)` — pulls USDC, swaps USDC→ETH on a Base DEX
  (Uniswap), deposits the ETH into `DeployerGasTank` crediting `creator`. `minEthOut` for slippage.
- **Decoupled from the source of the USDC** — it doesn't touch assurance-contract internals. The
  USDC can come from a creator's *withdrawn* project proceeds, a donation earmarked for gas, or a
  purpose-built "fund the gas commons" cause. This keeps dog-fooding clean without entangling the
  funder with LazyGiving's contracts.

**Do not siphon in-flight backer contributions.** USDC sitting in a live assurance contract is the
backers' refundable money; it must not be routed to gas before the project resolves. Tank funding
comes only from withdrawn proceeds, earmarked donations, or a dedicated gas-funding cause.

**USDC→ETH is onchain-easy (a DEX swap). USDC→fiat (e.g. CAD for Canadian projects) is NOT this** —
that's the regulated offramp direction from [bridges.md](/specs/tech/bridges.md) (KYC-gated,
licensed) and `GasTankFunder` is not a template for it. Same words ("do something with the USDC"),
very different problem.

## Sponsored-gas refund settlement service

The settlement service credits each sponsor with the unused portion of the maximum gas charge reserved for their operation. It uses the final charge recorded by the EntryPoint after execution. This applies to statement and deployer tanks on supported v0.6 and v0.7 deployments.

### Contract and service flow

1. During validation, reserve the maximum charge from the sponsor's spendable balance and record a pending quote. Store its original sponsor, maximum charge, paymaster face, and UserOperation hash. Emit enough information to match the quote to the configured EntryPoint on that chain. Keep the existing wallet quota charge based on the maximum.
2. The service reads finalized transaction receipts from configured deployments. Match each quote to the corresponding EntryPoint operation event in the same receipt using the UserOperation hash and paymaster face. Use the event's final gas cost for successful and failed operations. Hold ambiguous or missing matches for investigation.
3. The service submits the final cost for the quote. The tank checks the caller's settlement role, that the quote is pending, and that the cost is between zero and the reserved maximum. In one transaction it marks the quote settled and credits the difference to the original sponsor, including closing quotes with zero refund. Emit the credited amount for reconciliation.
4. Persist scan progress per chain and make it possible to replay from deployment. Before marking work complete, confirm the settlement transaction and reconcile against the tank's state. Retries and duplicate submissions must never credit the same quote twice.

The paymaster callback leaves the pending quote for the service. EntryPoint deposit changes do not determine refunds. Deposit maintenance must stay available while refunds are pending, and surplus withdrawals must preserve both spendable sponsor balances and funds that may still be owed on open quotes.

### Trust and failure behavior

- The tank trusts the settlement role to report the final cost correctly. The role can settle existing quotes only. It cannot withdraw funds, change recipients, create quotes, or administer the tank. A separate administrator can pause or rotate the role.
- Set an explicit on-chain ceiling on the ETH exposed to the settlement role. A per-quote ceiling alone allows repeated false credits to consume a shared deposit. Define how the exposure budget is replenished and keep production funding within the accepted loss limit.
- If the service is offline, quotes remain pending and sponsors may temporarily run low on spendable credit. A replacement worker can recover from finalized receipts. Surface the outstanding amount, oldest pending quote, and failed submissions to operators. Preserve the app's self-paid transaction path when sponsorship is unavailable.

### Acceptance criteria

- Against real v0.6 and v0.7 EntryPoints, the sponsor's net charge equals the final event cost, including callback overhead and any applicable unused-gas penalty.
- Multiple sponsors in one bundle and across successive bundles receive the correct credits. Unrelated deposits leave refund amounts unchanged. Failed operations settle using their recorded charge.
- Duplicate submissions, restarts, and overlapping workers issue at most one credit per quote. Unauthorized submissions and out-of-range costs leave balances unchanged.
- With the service paused, pending refunds remain recoverable, protected balances remain backed, and users can submit self-paid transactions.

## Open / deferred

- **Human live trace and cap tuning:** the Kernel v3 calldata format is already confirmed against the
  real permissionless helper used by Privy, so decoder implementation is no longer blocked. The final
  browser-login trace is a belt-and-suspenders end-to-end test requiring Privy email OTP; use its full
  UserOp overhead to replace placeholder production caps. See
  [sponsored-gas-live-trace.md](/workflow/sponsored-gas-live-trace.md).
- ~~Add the ERC-4337 dependency to `hardhat/package.json` (`@account-abstraction/contracts`, EntryPoint
  v0.7) when implementation starts.~~ Done in the initial `DeployerGasTank` spike.
- `GasTankFunder` DEX specifics before deployment (**does not block sponsored gas; direct ETH
  `fundTank` is the v1 path**): pin Uniswap v3 router + USDC/WETH addresses + fee tier on Base / Base
  Sepolia. Mock-router unit coverage exists; add a fork or testnet swap proof before production
  funding use. A 2026-07-24 Base Sepolia RPC probe confirmed canonical WETH
  (`0x4200…0006`) is deployed, but the canonical Base Uniswap v3 SwapRouter02
  (`0x2626…e481`) and factory (`0x3312…FDfD`) addresses have no code on chain 84532. The deployed
  USDZZZ payment token consequently has no canonical Uniswap v3 test pool to exercise; choose a
  Base-Sepolia-compatible DEX or deliberately deploy test-only swap infrastructure before deploying
  the funder there.
- Tune cap/minimum-contribution values from real UserOp overhead before mainnet (placeholders ship
  for testnet — see Decision 4).
- Gated-tank co-signature mode (deferred anti-abuse lever; this is also where a per-session cap would
  live if we ever add one).
- The broader "gather USDC, convert/route it" infrastructure that `GasTankFunder` is the first
  instance of — including the genuinely hard USDC→fiat offramp case.

**Decision record:** the *why* behind the custom-paymaster / Privy / Pimlico choices — and
the alternatives we rejected — is frozen in
[ADR 0001](/specs/decisions/0001-custom-onchain-paymaster.md). This spec is the living
"what"; edit it freely. To *reverse* one of those decisions, write a new ADR rather than
rewriting the record.
