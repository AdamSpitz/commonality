# Second look at the contract-intent triage fixes (2026-12-10)

None of the fixes in [contract-intent-review-2026-12-09.md](./contract-intent-review-2026-12-09.md) (sections A–D) had Adam's explicit okay. This file goes through each fix diff. **OK** means the change looks right. **Question** means a decision or a doubt to talk through.

## A. Problems with the check itself

- **A1. Retry parts with no reusable verdict** (verifier repo `1241675`). **OK.** A selected part never reuses an old result. Any other part reuses only a matching pass, fail, or uncertain result.
- **A2. "You have no tools" prompt + one retry** (`9b4990a5`). **OK.** Nit: on a retry, the first attempt's token usage is dropped, so the reported cost is a little low.
- **A3. Reused-part provenance** (verifier `623dd00`). **OK.**

## B. Fix (confirmed)

- **B1. Registry-resolved `refuse()` waits out the claim period** (`24cdbfdf`). **OK.** Note: a refusal hands the money back to contributors, so a hijacked payout gained nothing from refusing. The harm was griefing, which can't be undone. Gating it costs the real owner only a delay.
- **B2. Base `PremintingERC1155` uses the clone's bridge rule** (`195c729c`). **OK.** Factory receipts are clones and already used this rule, so live flows don't change. Holders can no longer push receipts *into* a bridge themselves; the bridge has to pull them.
- **B3. Only the canonical Kernel mode words** (`93a1dcd0`). **OK**, assuming Privy/permissionless always sends the default single and batch words. The existing `hardhat/scripts/confirm-kernel-v3-calldata.mjs` is the place to confirm it. **Question:** has it been re-run since this change?
- **B4. Pin the veto window to one control epoch** (`cb07e13d`). **OK.** Third-party contracts can only be created while the channel is *not* controlled, so "epoch count at registration" is exactly "the first control take after creation", the same as the old scan. **Question (small doc issue):** `channel-claiming.md` still says "Before success is locked, a release-and-retake veto is still possible". With the epoch pinned, a retake no longer opens a new window, so that sentence looks stale. (What release *does* still do: while control is released, `_vetoWindowElapsed` returns false, so the contract can't succeed and will likely run out its deadline. That was already true before.)

## C. Probably fix

- **C1. Prospective content ids colliding across channels** (`7a0eb311`). **OK.** A real collision, and a clean shared rule. The suffix rule bans only the separator character, which is enough because the channel part can't contain `:` or `/`.
- **C2. Clear a scheduled spend when its note is deleted** (`11ca8a14`). **OK.**
- **C3. Refund/redeem settlement** (`32b7b6f5`). Mixed:
  - Saturating `claimableReimbursement`: **OK.** It's a real fix; a market's earnings view dropping could block principal redeem.
  - Refund requires the receipt balance to drop by `count`: **OK.**
  - **Question: the "both legs pay the same token" check in redeem does nothing.** `_redeemPrincipal` and `_withdrawReimbursement` each read `IFundingMarket(market).paymentToken()` themselves. The new code reads it a third time and compares. The check can fail only if a market changes its payment token in the middle of the call. I'd remove it, or replace it with a check that actually means something. The commit message presents it as a real safeguard.
  - **Question:** refund now proves the shares left, but redeem doesn't check anything about the shares. (They may be internal market accounting rather than a token, in which case nothing can be checked.) Is "a zero payout still closes the receipt" the behavior you want?
- **C4. Refusing a successful pot frees its work ids** (`ccdcb82e`). The code looks right, but **this is a product decision, not a bug fix**:
  - Before: if a recipient refused a successful pot, that work title stayed reserved forever.
  - Now: refusal frees it, so anyone can immediately start a new third-party project for the same work.
  - **Question:** is that what a recipient who says "I don't want this" would expect? They might have to refuse over and over. Maybe that's fine, since each new attempt needs fresh money and they can refuse again. But the choice should be yours.
  - Smaller point: the registry asks the project `proceedsRefused()` inside a try/catch, so projects deployed before this change count as "not refused". That's fine locally, but it matters for any existing testnet deployment.
- **C5. Veto window length frozen at registration** (`4fe13728`). **OK.** Note: this also means a *shorter* global window doesn't help contracts that are already registered. That's consistent, just stating it.

## D. Decide the intent, then fix or document

These were all "decide the intent" items, and each one was decided without you. Worth a yes/no on each intent, even where the code is fine.

- **D1. Ticket work reservations stay on the transit address** (`1033bb0f`). Comment only, no code change. **Question:** do you agree with the intent? After redeem, the same real-world work can be named again by a later ticket or by the destination wallet's own projects, because the reservation is keyed to the transit address.
- **D2. Namespace must be a lowercase slug** (`70fb56b0`). The restriction itself is harmless; `x`, `youtube`, `substack`, `dns` all fit. **But the stated reason and the test are wrong:**
  - The commit, the library's doc comment, and the triage note all say `dns:example` + `org` collides with `dns` + `example.org`. It doesn't: those hash `dns:example:org` and `dns:example.org`, which are different. The real collision would be `dns:example` + `org` vs `dns` + `example:org`.
  - The test (`BeneficiaryVerifier` "rejects a namespace spelling…") signs for `id("dns:example.org")` and then calls with `"dns:example", "org"`. That call would fail on the signature anyway, even without the new rule. So **the test doesn't fail if the fix is reverted**, which breaks the triage file's own rule.
  - Every variant of the attack also needs the trusted verifier to sign a bad namespace hash. So the real exposure is "the verifier signs something wrong", not "an attacker spells it differently".
  - **Question:** keep the rule (cheap hardening) but fix the comment and the test? Or drop it?
- **D3. Deposits must deliver the full amount** (`76df071b`). **OK.** The tokens are now pulled before the note is created. That's fine: the function is `nonReentrant`, and receiving the ERC-1155 only calls back into this contract.
- **D4. Receipt owner limited to handing off inventory they hold** (`aa91d809`). The code is fine. **Question:** the intent. The note says the owner hub "was not intended", but nobody asked you. Also, a test (`DelegatableNotes.bugs`) had to add a bridge listing to keep passing, because it relied on the old owner hub. Was any real flow (scripts, seeding, manual setup) relying on holders sending receipts *to* the owner? I found no such use in the contracts.
- **D5. Guardian can disallow a payment token** (`86571a5c`). **OK.** It matches the `Guardable` convention. Notes:
  - `PaymentTokenRegistry` changes base contract, so existing deployments need a redeploy.
  - The deploy script never calls `setGuardian`, the same as every other `Guardable` contract today, so in practice nothing changes until the timelock/Safe work happens.
  - Disallowing a token only affects new projects, not ones that already exist.

## Summary of what needs your call

1. C3: remove the no-op same-token check (or replace it with a real one).
2. C4: should refusing a successful pot free the work title for others?
3. D1, D4: confirm the intents that were decided for you.
4. D2: the stated collision is wrong and the test doesn't really protect the fix. Keep the rule with a corrected comment and test, or drop it?
5. B3: re-run the real-calldata confirmation script?
6. B4: fix the stale sentence in `channel-claiming.md`.
