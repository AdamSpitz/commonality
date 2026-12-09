# 0032. Sponsored-gas refunds overcharge a small buffer instead of using a settlement service

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related specs:** [sponsored-gas](../tech/sponsored-gas.md)
- **Related:** [0001](./0001-custom-onchain-paymaster.md)

## Context

A gas tank reserves the maximum possible cost of an operation during validation. After the operation, it returns the unused part to the sponsor.

The cost that the EntryPoint passes to `postOp` is not the final charge. After `postOp`, the EntryPoint also charges for `postOp` itself and its own bookkeeping. On v0.7 it adds a 10% penalty on unused execution gas. If we refund based on the reported cost, the sponsor pays slightly less than the real cost. Because all sponsors share one EntryPoint deposit per face, the gap comes out of other sponsors' money. The amount is a fraction of a cent per operation, but it is a cross-sponsor leak.

We tried and rejected two other approaches:

- **Measuring deposit changes.** A deposit change can come from another sponsor or a top-up, so it cannot be attributed to one operation.
- **An off-chain settlement service.** This would read the final charge from receipts and report it to the tank through a trusted role. It is exact, but it adds a trusted key that can credit ETH, a server to run, and refunds that stay pending while the service is down. That is a larger risk than the error it fixes, and it goes against the no-trusted-operator design of [0001](./0001-custom-onchain-paymaster.md).

## Decision

`postOp` charges the reported cost plus a fixed ceiling on the gas the EntryPoint adds afterwards. It refunds `quoted − charge`, never below zero.

- **v0.7:** the extra gas is `POST_OP_GAS + 10% × (callGasLimit + paymasterPostOpGasLimit)`, priced at the fee the EntryPoint passes to `postOp`.
- **v0.6:** the extra gas is `POST_OP_GAS` (v0.6 has no penalty), priced as `min(maxFeePerGas, maxPriorityFeePerGas + basefee)`, the same way the EntryPoint prices it.
- `POST_OP_GAS` (`SponsoredGasFees.sol`) is 80,000. The real-EntryPoint test passes at 20,000, so the constant has about 4× headroom.

## The invariant

1. Each sponsor pays at least the EntryPoint's final charge for their own operation.
2. As a result, the ETH the tank controls (vault balance plus face deposits) always covers `totalTankBalance`. No sponsor's balance pays for another sponsor's operation.

The invariant is checked by `hardhat/test/GasTankSettlementInvariant.test.js` against the real v0.7 EntryPoint. The test covers two sponsors in one bundle, a failed operation, a large unused-gas penalty, and a top-up between bundles. With the buffer set to zero, the test fails.

## Consequences

- Sponsors are overcharged by up to the buffer on each operation. At Base fee levels this is well under a cent. The extra stays in the deposit as surplus, which only the owner can withdraw through `withdrawQuotedGasSurplus`, and only beyond `totalTankBalance`. It is never taken from a sponsor's balance.
- If EntryPoint v0.7 finishes an operation without a successful `postOp` callback, the full quote remains charged. When EntryPoint reserves a quote, it removes the prefund from the available deposit and the tank debits the same amount from the sponsor. A later refund increases available custody by at least as much as it increases sponsor balances, so maintenance and surplus withdrawal can use the available custody while quotes are outstanding.
- There is no trusted reporter and no off-chain service, and no refund is ever left pending.
- **Accepted, not a finding:** refunds are not exact to the wei. A review that flags "postOp's `actualGasCost` excludes post-op gas and penalty" should point here. The issue it describes is covered by the buffer and tested by the invariant.
- **Re-check when** `postOp` or the vault's settlement code gets more expensive, the EntryPoint version changes, or a hard fork reprices storage. The test will fail if the buffer becomes too small.
- v0.6 has no separate post-operation gas field, so the paymaster cannot require one the way v0.7 does. A skipped `postOp` still leaves the full quote charged. The same settlement rule is tested by `hardhat/test/GasTankSettlementInvariantV06.test.js` against the vendored v0.6 EntryPoint.
