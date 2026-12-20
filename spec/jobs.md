# Jobs and the delivery stream

## Job

A buyer orders from one offer with a signed `job`:

The service `inference/prompt-v1` and its `input` here are examples only: the protocol defines no services
([encoding](encoding.md#service-ids)).

```json
{
  "requestId": "<32 lower-case hex, random>",
  "offerId": "<envelope ID of the offer>",
  "seller": "<seller public key>",
  "service": "inference/prompt-v1",
  "maxCredits": 6,
  "input": { "prompt": "hello" },
  "issuedAt": 1765700000,
  "expiresAt": 1765700030
}
```

- `seller` MUST equal the offer's signer and the receiving node's own key.
- `maxCredits`: the buyer's signed spending cap for this job, integer 0–1,000,000. The seller MUST NOT charge more.
- Lifetime: at most the offer's `maxSeconds`, else 30 s.
- `requestHash`, the job's envelope ID, names the job everywhere after this. A seller MUST refuse a job it has
  already accepted (replay).

### Detached input

If `canonical(input)` is larger than 4,096 bytes, the job carries `"inputHash": hash(input)` **instead of** `input`,
and the request body is `{ "job": <envelope>, "input": <input> }`. The seller checks the hash. Input is at most
1,048,576 bytes canonical. Peer-transport (libp2p) routes and quoted jobs carry inline input only.

## Request

`POST /v1/jobs` on the offer's `origin`, body = the job envelope (or the detached form). Optional headers:

| Header | Content |
| --- | --- |
| `x-silkbroad-payment` | payment authorization, required exactly when the offer has `details.payment` ([payment](payment.md)) |
| `x-silkbroad-pass` | a subscription pass instead of a payment ([billing](billing.md#subscriptions)) |

A refusal is an HTTP error status before any stream starts; `402` with `insufficient_credit` means prepaid credit
does not cover one unit, and `429` with `pass_exhausted` means the pass already covered `details.passJobs` jobs.
`429` with `busy` means the seller already runs all the jobs it can at once, and `429` with `sold_out` means the
offer's `details.capacity.available` is used up ([listings](listings.md#capacity)). Both may clear later; a buyer
may try another offer.

## Stream

On success the seller answers `200` with `content-type: application/x-ndjson`: one signed envelope per line,
all signed by the seller, all carrying the job's `requestHash`, at most 96 KiB in total. A response may carry
`x-silkbroad-credit: <atoms>`, the seller-reported prepaid balance left for this buyer key (over libp2p: a
`credit=<atoms>` line before the first frame, [transport](transport.md#libp2p-optional)).

Frames, in this order:

1. **`chunk`** `{ requestHash, seq, text }`: output piece. `seq` counts from 0 with no gaps; `text` is 1–256
   UTF-8 bytes; at most 256 chunks. Output is the concatenation of all `text`.
2. **`usage`** `{ requestHash, step, usage, simulatedCharged }`: interim usage of a session, interleaved with
   chunks ([billing](billing.md#sessions)).
3. **`pass`** (subscriptions only, right before the receipt), see [billing](billing.md#subscriptions).
4. **`receipt`**, exactly one, last:

```json
{
  "requestHash": "<job ID>",
  "seq": 3,
  "outputHash": "<sha256 hex of the output bytes>",
  "simulatedCharged": 6,
  "usage": { "per": "unit:token", "quantity": 3 },
  "settlement": "local-simulation-only"
}
```

- `seq`: number of chunks sent (at least 1: a job with no output fails).
- `outputHash`: SHA-256 of the exact output bytes.
- `simulatedCharged`: the charge in credits, never above `maxCredits`, and checked against the offer
  terms ([billing](billing.md)). The name is historical: the same member holds the real charge on paid jobs.
- `usage`: present exactly when the offer is metered.
- `settlement`: `local-simulation-only` for unpaid offers, `exact-eip3009` for paid ones.

The buyer MUST reject the stream if any frame has the wrong signer, request or sequence, if anything follows the
receipt, if the output does not hash to `outputHash`, or if the stream ends without a receipt. A stream cut
before the receipt is an undelivered job: the seller MUST NOT settle a payment for it.

A seller SHOULD sign chunks in batches (for example every 100 ms or 256 bytes) to keep signatures cheap; the
wire format is the same.
