# Billing types

The core never names a service type. It carries signed terms and signed usage; a seller prices per **job**, per
**second**, per subscription **period**, or per a **unit** it counts itself, and signs the count into the receipt.

## Terms

Fixed price per job:

```json
{ "unit": "simulated-credit/job", "price": 3 }
```

Metered:

```json
{ "unit": "simulated-credit", "per": "unit:token", "price": 2 }
```

- `per`: `job`, `second`, `period`, or `unit:NAME` where NAME matches `[a-z][a-z0-9-]{0,31}`
  (`unit:request`, `unit:token`, `unit:byte`, `unit:gb`, ...).
- `price` (offers) or `indicativeMax` (bids): integer credits, 0–1,000,000.
- Credits convert to a token amount only through payment terms ([payment](payment.md)).

## Charge rules (what a buyer checks)

- Fixed price: the receipt has no `usage` and `simulatedCharged == price`.
- Metered: `usage = { per, quantity }` with `per` equal to the offer's, `quantity` an integer 0–10^15, and
  `simulatedCharged == price × quantity`.
- Always `simulatedCharged <= maxCredits` of the job.

When the next units would pass the cap, the seller stops and still ends the job with a receipt for what was
delivered: service stops when payment stops.

## Who counts

- `unit:byte`: delivered output bytes.
- `second`: elapsed seconds, rounded up, at least 1.
- `job`: 1.
- `period`: 1 for the paid job that buys a pass, 0 for jobs that use a pass.
- any other `unit:NAME`: the seller's connector.

The protocol does not prove a count. Buyers bound their exposure with caps, prepaid credit and local spending
limits, and answer overcounting with signed reports (reason `overcharged`, which embeds the receipt) and paid
reviews ([assertions](assertions.md)).

## Sessions

A per-second offer with `details.step = S` is a session. Every S seconds the seller sends a signed `usage` frame:

```json
{ "requestHash": "…", "step": 3, "usage": { "per": "second", "quantity": 30 }, "simulatedCharged": 30 }
```

The buyer checks that `step` is the previous step + 1, `per` matches, `quantity` never decreases,
`simulatedCharged == price × quantity <= maxCredits`, and that the final receipt bills at least the last interim
quantity. A buyer limits a session to N steps by signing `maxCredits = price × S × N`.

## Subscriptions

An offer with `per: "period"` and `details.period = P` (1 s to 366 days) sells access for P seconds. After the paid
job is delivered, the seller sends a `pass` frame before the receipt:

```json
{ "requestHash": "<paying job>", "buyer": "<buyer key>", "service": "…", "issuedAt": 1765700000, "expiresAt": 1765703600 }
```

`expiresAt - issuedAt` is between 1 s and 366 days. A later job for the same service sends the pass envelope as
`x-silkbroad-pass: base64url(canonical(pass))` (over libp2p: a `pass=` line, [transport](transport.md#libp2p-optional)) instead of a payment and signs `maxCredits: 0`. The seller checks
signature (its own), buyer (the job's signer), service and expiry; the receipt bills `quantity: 0`. A buyer that
did not ask to subscribe never takes a per-period offer.

### Fair use

An offer MAY cap how many jobs one pass covers with `details.passJobs = N` (1 to 1,000,000). The seller counts
the jobs it accepts with each pass (by the pass's `requestHash`) and refuses job N + 1 and later with `429` and
`pass_exhausted`; the buyer may buy a new pass. Refused jobs do not count. Without `passJobs` a pass covers any
number of jobs until it expires. `passJobs` only appears with `per: "period"`.
