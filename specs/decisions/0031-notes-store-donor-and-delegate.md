# 0031. Notes store a donor and an optional delegate

- **Status:** Accepted
- **Date:** 2026-12-07
- **Amends:** [0016](./0016-one-hop-delegation.md)
- **Related specs:** [delegation](../tech/subsystems/delegation/README.md), [one-hop](../tech/subsystems/delegation/one-hop.md)

## Context

One delegate per note was already the product rule. The chain hash and caller-supplied address arrays existed so the contract could represent longer chains the product does not allow. Partial replacement minted a new note id so a stable id would not change hands under a delegate during a split. Receipt splits then had to divide unpaid reimbursement fractions.

There are no users to stay compatible with.

## Decision

Each note stores `donor` and `delegate`. Zero means undelegated. Callers do not pass an owners list or a chain hash. Replacing a delegate keeps the same note id. There is no partial replacement.

Cash notes (ERC-20) can split. Receipt notes stay whole (`ReceiptsStayWhole`). Refunds, reimbursements, and redemptions come out as new cash notes that carry the receipt's donor, delegate, and spending rules.

## Consequences

A donor cannot reassign half of an open receipt while the delegate keeps the other half. They can still take the whole receipt back, or split cash before it is spent and after it comes back. A delegate does not have to ask the donor to re-delegate every repayment.
