# 0029. Mainnet `commonality.works` follows DNSLink TXT records

- **Status:** Accepted
- **Date:** 2026-12-07
- **Related specs:** [`workflow/deployment.md`](../../workflow/deployment.md), [`specs/tech/eliminating-ipfs.md`](../tech/eliminating-ipfs.md)

## Context

Mainnet UI builds stay immutable IPFS CIDs. ENS contenthashes point directly at `ipfs://<cid>` (no IPNS), so each ENS update is an L1 transaction. `commonality.works` still needs a way to show the same build in a normal browser. Two options were open: update a DNSLink TXT record to that CID on every release, or set DNS once as a Cloudflare-proxied CNAME to `<name>.commonality.eth.limo` so the hostname tracks the ENS contenthash.

Testnet does not use either shape for browsers. It uses a Cloudflare Worker that resolves a stable IPNS name. Nested `*.testnet.commonality.eth.limo` names already fail TLS, so "CNAME to eth.limo" was unproven for mainnet hostnames too.

## Decision

For mainnet, `*.commonality.works` uses DNSLink TXT records updated to the same `ipfs://<cid>` as the ENS contenthash on each UI release. DNS is not a one-time pointer.

This does not change testnet, which stays on the Worker plus IPNS. It does not add IPNS to mainnet. ENS contenthashes remain direct CID pins.

## Alternatives considered

- **Proxied CNAME to `<name>.commonality.eth.limo`** — one-time DNS, and `.works` would follow the on-chain contenthash. Rejected for now because it depends on eth.limo uptime and certificate issuance, and the nested-name TLS failure made that path untrustworthy without a fresh proof. Cloudflare would also have to flatten the CNAME and terminate TLS for `*.commonality.works`.
- **Mainnet Cloudflare Worker that resolves the ENS contenthash** — would keep a one-time DNS record and still require the ENS owner to move the CID. Not chosen. The existing Worker is built around IPNS, and copying that forward would reintroduce the key file mainnet is trying to avoid.

## Consequences

- Every mainnet UI release updates DNS as well as ENS. A zone edit can change the live `.works` site without an L1 transaction. That is a weaker deploy gate than ENS-only, and it is accepted for the normal hostname. ENS remains the auditable, key-gated pointer.
- `scripts/deploy-mainnet.sh` (not written yet) must update those TXT records, not publish IPNS and not CNAME to eth.limo.
- Revisit if eth.limo reliably serves one-level `*.commonality.eth.limo` with valid TLS, or if we deliberately build a mainnet Worker that reads the ENS contenthash and does not hold an IPNS key. Either would let us stop per-release DNS writes.
