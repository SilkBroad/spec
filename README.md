# SilkBroad protocol specification

SilkBroad is a permissionless peer-to-peer market where anyone can offer or ask for a service (AI inference first,
then any digital service), agree terms, get it delivered and pay, with no account, operator or central server.
This repository is the protocol itself, so that anyone can write a compatible node, client or connector
without reading the reference implementation.

The reference implementation is [SilkBroad/silkbroad](https://github.com/SilkBroad/silkbroad) (Node.js).
On-chain pieces are in [SilkBroad/contracts](https://github.com/SilkBroad/contracts).

## Documents

| Document | Covers |
| --- | --- |
| [spec/encoding.md](spec/encoding.md) | Canonical JSON, keys, signed envelopes, IDs, time |
| [spec/listings.md](spec/listings.md) | Offers and bids, service IDs, terms, details |
| [spec/jobs.md](spec/jobs.md) | Jobs, detached input, the delivery stream: chunks, usage, passes, receipts |
| [spec/billing.md](spec/billing.md) | Billing types: per job, second, period, named unit; sessions; subscriptions |
| [spec/delivery.md](spec/delivery.md) | Delivery modes: on-protocol and side delivery with sealed grants |
| [spec/payment.md](spec/payment.md) | The `exact-eip3009` payment scheme and prepaid credit |
| [spec/assertions.md](spec/assertions.md) | Reports, trust lists and attestations |
| [spec/claims.md](spec/claims.md) | Problem reports from buyers, refunds and refund policies |
| [spec/transport.md](spec/transport.md) | HTTP routes and libp2p gossip topics |
| [spec/connectors.md](spec/connectors.md) | Language-neutral connector interface: child process or HTTP, JSON lines |
| [vectors/](vectors/) | Signed test vectors and an independent verifier |

Words in **MUST**, **MUST NOT**, **SHOULD** and **MAY** follow RFC 2119.

## Status and versioning

- This text describes **protocol version 1** (`"version": 1` in every envelope) as implemented by
  `SilkBroad/silkbroad` at commit `bc9c546` (2026-12-14).
- The spec is versioned on its own with tags `vMAJOR.MINOR.PATCH`, independent of node releases.
  A MAJOR bump changes the envelope `version` or breaks a validity rule; MINOR adds an optional field,
  envelope kind, billing unit or delivery mode that old peers can ignore; PATCH is wording only.
- Every change lands here first, then in the reference node. The node pins the spec version it implements.
- Services are versioned separately in their own IDs (`inference/prompt-v1`), so a new service never needs a protocol bump.
- See [CHANGELOG.md](CHANGELOG.md).

## Conformance

`node vectors/verify.mjs` checks every vector with Node's built-in crypto only, written from this text and not
from the reference node. A new implementation SHOULD accept every vector in `vectors/valid/` and reject every
one in `vectors/invalid/`.

## Design principles

- The core carries signed terms, signed usage and signed assertions, and never names a service type.
- Listings are free and expire; there is no global order book, stake, token or mandatory operator.
- Each party checks what it receives locally. A signature identifies who said something, not that it is true.
- Payment is replaceable and bound to the signed job; the protocol never holds funds.

## License

Apache-2.0
