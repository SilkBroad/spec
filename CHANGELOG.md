# Changelog

## Unreleased (MINOR, to be tagged v1.1.0)

- Market directory (spec/transport.md): optional `POST /v1/market` (a seller announces its origin; the directory reads
  that origin's own signed listings) and `GET /v1/market` (the listed offers as signed). Offer `details.description` and
  `details.exampleInput` tell buyers what an offer sells; receivers may ignore them. No envelope change.

- Problem reports and refunds (spec/claims.md): new envelope kinds `claim` (the buyer's signed problem report on one
  job, embedding the job and receipt, asking a refund in atoms or none) and `resolution` (the seller's signed
  answer: `refunded` with a tx hash, `credited` to prepaid balance, or `none`); `POST /v1/claims` and libp2p
  `/silkbroad/claim/1.0.0`, idempotent; optional offer `details.claims` (`window`, `refund`: `none`,
  `discretionary`, `full`) that receivers may ignore; report reason `unresolved-claim`. Refunds stay voluntary: the
  protocol holds no funds (SilkBroad/silkbroad#289). Vectors 23-30.

- Offer `details.capacity` (`concurrent`, `available`): a seller states how many jobs it runs at once and how
  many more units it will sell; it refuses beyond that with `429 busy` or `429 sold_out` and re-signs the offer
  when capacity changes. Receivers that do not understand it may ignore it (SilkBroad/silkbroad#286). Vector 22.

- Connector protocol (spec/connectors.md): a language-neutral interface between a node and the connector that
  does the work, as JSON lines over a child process's stdin/stdout or over HTTP, with connector-reported usage
  (`meter`) and cancel. Local to one seller; no wire change between peers (SilkBroad/silkbroad#243).
  Transcripts in vectors/connector/.
- Connector tunnel delivery (`delivery: "tunnel"`): the connector validates the buyer's `destination` and answers
  a run with `connect {address}`; the node dials that address and keeps metering, caps, receipts and payment
  (SilkBroad/silkbroad#244).
- Neutral libp2p job stream `/silkbroad/job/1.0.0` for jobs of any service; sellers also serve the former name
  `/silkbroad/signed-inference/1.0.0` until v1.2 and buyers offer both. Service IDs in the spec are examples only;
  services live outside the protocol (SilkBroad/silkbroad#242). `index.json` lists the stream names.
- Tunnel delivery mode (`details.delivery: "tunnel"`, service `net/tunnel-v1`, libp2p protocol
  `/silkbroad/tunnel/1.0.0`): sell proxy bandwidth metered per `unit:byte`, `unit:kib` or `unit:mib`
  (SilkBroad/silkbroad#106). Vectors 15-17.
- Paid tunnels: frame type 6 PAYMENT (the `x-silkbroad-payment` value) after JOB when the offer has
  `details.payment`; the payment may lower the cap; settle only after the receipt is sent.
- Offer `details.routes`: libp2p multiaddrs ending in the signer's peer ID (a transport hint, ignored by HTTP-only
  receivers). An offer with routes takes libp2p jobs from any buyer (open admission); the job protocol is named
  `/silkbroad/signed-inference/1.0.0` (SilkBroad/silkbroad#107). Vector 18.
- Offer `details.passJobs`: fair-use cap on the jobs one subscription pass covers; over it the seller answers
  `429 pass_exhausted` (SilkBroad/silkbroad#149). Vector 19.
- Metered deposits for paid metered offers and paid tunnels: `details.payment.maxDeposit`, payment
  `{ ..., "deposit": atoms }`, the remaining deposit is the job's limit and only the receipt's charge is spent
  (SilkBroad/silkbroad#152, as implemented in the node since #106). Vector 20.
- Paid jobs over libp2p: on `/silkbroad/signed-inference/1.0.0` the `x-silkbroad-payment` value follows the job
  envelope after one newline (SilkBroad/silkbroad#154).
- Prepaid balance over libp2p: the seller writes `credit=<atoms>` (the `x-silkbroad-credit` value) as one line
  before the first frame (SilkBroad/silkbroad#156).
- Subscription passes over libp2p: a pass job writes `pass=<x-silkbroad-pass value>` as the line after the job
  envelope instead of a payment (SilkBroad/silkbroad#186).
- Open tunnels: a tunnel offer may list `details.routes`; it then takes tunnels from any buyer, like any routed
  offer, and a buyer dials one of those routes (SilkBroad/silkbroad#193).
- Review escrow: `details.payment.escrow` (`contract`, `reviewers`, `maxSeconds`) lets a buyer pay one job into a
  ReviewEscrow contract with payment `{ ..., "escrow": { "reviewer", "deadline" } }`; a review offer with
  `details.verdictSigner` returns an EIP-712 verdict that releases or refunds it (SilkBroad/silkbroad#48). Vector 21.

## v1.0.0

- First written specification of protocol version 1, extracted from the reference node at `bc9c546`:
  envelopes, listings, jobs and stream frames, billing (job, second, period, unit), sessions,
  subscriptions, delivery modes, `exact-eip3009` payment with prepaid credit, reports, trust lists,
  attestations, HTTP routes and gossip topics. Test vectors and an independent verifier.
