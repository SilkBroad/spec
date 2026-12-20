# Test vectors

- `valid/`: envelopes an implementation MUST accept at time `now` from `index.json`. They form one story: a
  metered offer, a job for it, three chunks, the receipt, an attestation and an overcharged report on that
  receipt, plus a fixed-price offer, a bid, a detached-input job, a session usage frame, a pass, a trust list, tunnel
  vectors, an offer with libp2p routes and a subscription offer with a fair-use cap, a paid metered offer that takes deposits and a paid offer that
  takes review escrow, an offer that states its capacity, and problem reports: a paid offer with a refund policy,
  its job and receipt, a claim and its refund, a report-only claim and its answer, and an `unresolved-claim` report.
- `invalid/`: envelopes that break exactly one rule of [spec/encoding.md](../spec/encoding.md); an implementation
  MUST reject each.
- `index.json`: file, kind, envelope ID, size limit and a note for each vector, the test keys, and `now`.
- Each file is the exact bytes on the wire (canonical JSON, no trailing newline).

- `connector/`: connector transcripts for [spec/connectors.md](../spec/connectors.md) (`> ` node to connector,
  `< ` connector to node); `valid/` MUST pass and each `invalid/` file breaks one rule. [connector.mjs](connector.mjs)
  checks them.

`node vectors/verify.mjs` checks them with [lib.mjs](lib.mjs), a ~60-line implementation of the encoding rules
written from this spec. `node vectors/generate.mjs` rebuilds them deterministically (Ed25519 signatures are
deterministic and the keys come from fixed labels). CI fails if they drift.

The keys are public test keys derived from labels. Never use them for anything real.
