# Problem reports and refunds

A buyer that is unhappy with a job tells the seller with a signed **claim**. The seller answers with a signed
**resolution**: a refund, a credit, or a decline. Both sides keep a signed record, and either can show it to anyone.

Refunds are voluntary. The protocol never holds funds and cannot force a seller to pay back. What it gives is a
standard way to ask and answer, an offer member where a seller states its refund policy in advance, and a
[report reason](assertions.md#report) for claims a seller ignores or declines, so the market can rank on it. A buyer
that needs a refund it can enforce pays into the [review escrow](payment.md#review-escrow) instead.

## Claim

Signed by the buyer key that signed the job:

```json
{
  "job": { "version": 1, "kind": "job", "…": "the job envelope" },
  "receipt": { "version": 1, "kind": "receipt", "…": "the seller's receipt envelope, or null" },
  "problem": "wrong-output",
  "note": "Asked for JSON, got plain text.",
  "refund": 3000,
  "issuedAt": 1765700100,
  "expiresAt": 1766304900
}
```

| Member | Rule |
| --- | --- |
| `job` | the job envelope. The claim's signer MUST be the job's signer |
| `receipt` | the receipt envelope for that job, signed by the job's `seller`, with `requestHash` = the job's ID; `null` when the buyer never got one |
| `problem` | `not-delivered`, `wrong-output`, `incomplete`, `overcharged` or `other` |
| `note` | 0–512 UTF-8 bytes of free text for the seller |
| `refund` | integer: the token atoms the buyer asks back. `0` reports the problem and asks nothing. On a paid offer at most `job.maxCredits × atomsPerCredit`; on an unpaid offer `0` |
| `issuedAt`, `expiresAt` | lifetime, TTL at most 7 days |

- `not-delivered` is the only problem that MAY have `receipt: null`. Every other problem carries the receipt.
- A claim may be up to 32 KiB, since it embeds the job and the receipt.
- The **claim ID** is the claim's envelope ID. A buyer sends at most one claim per job; a seller answers a second
  claim on the same job with the resolution of the first.

## Resolution

Signed by the job's seller:

```json
{
  "claimId": "<claim envelope ID>",
  "requestHash": "<job ID>",
  "outcome": "refunded",
  "refund": 3000,
  "tx": "0x<32-byte transaction hash>",
  "note": ""
}
```

| Member | Rule |
| --- | --- |
| `claimId`, `requestHash` | the claim's envelope ID and its job's ID |
| `outcome` | `refunded`, `credited` or `none` (no refund) |
| `refund` | integer atoms paid back: 1 or more when `refunded` or `credited`, `0` when `none`. It MAY differ from what the claim asked (a partial refund) |
| `tx` | `refunded`: hash of the transaction on the offer's `chainId` that moves `refund` atoms of the offer's token to the address that paid the job (the payment's `from`). Otherwise `null` |
| `note` | 0–512 UTF-8 bytes of free text for the buyer |

- `credited` adds `refund` atoms to the buyer key's [prepaid balance](payment.md#prepaid-credit) on that offer;
  the next `x-silkbroad-credit` shows it. Only offers with `prepayJobs` or `maxDeposit` can credit.
- The seller sends a refund transaction before it signs `refunded`. A buyer SHOULD check `tx` on chain before it
  trusts the resolution.
- A resolution has no lifetime: it is a record, like a receipt.

## Asking and answering

The buyer sends the claim to the seller on the job's own path: `POST /v1/claims` on the offer's `origin`, or the
libp2p stream `/silkbroad/claim/1.0.0` ([transport](transport.md)). Body or stream: the claim envelope alone.

The seller checks the claim (signer, job, receipt, its own records of the job) and answers:

| HTTP | libp2p | Meaning |
| --- | --- | --- |
| `200` + resolution envelope | the resolution envelope, one line | decided |
| `202` | one line `pending` | taken, not decided yet |
| `400`, `404`, `410` | stream closed with no line | invalid claim, unknown job, or outside the seller's window |

Sending the same claim again is safe and is how a buyer asks for the answer later. A seller SHOULD answer within the
claim's lifetime; a claim that expires with no resolution is unanswered.

A seller decides however it likes: by hand, by rule, or by buying a review of the job (an ordinary review job,
[assertions](assertions.md#attestation)). A seller SHOULD refund `not-delivered` claims for jobs it settled
without a delivered receipt in its journal, since [payment](payment.md#authorization) never settles those.

## Refund policy

An offer MAY state its policy in `details.claims` ([listings](listings.md#protocol-members-of-details)):

```json
"claims": { "window": 604800, "refund": "full" }
```

| Member | Meaning |
| --- | --- |
| `window` | integer 3,600–7,776,000: seconds after the job's `issuedAt` during which the seller takes claims |
| `refund` | `none`: claims are heard but never refunded. `discretionary`: the seller decides each claim. `full`: the seller refunds in full (up to what it was paid for the job) any claim it receives within the window |

An offer without `claims` makes no promise. Its seller MAY still take claims. The policy is the seller's signed
statement: a buyer that holds a `full` offer, a claim within the window and an answer of `none` (or no answer) can show all
three in an `unresolved-claim` report.

## Escalation

If the seller answers `none`, or the claim expires unanswered, the buyer MAY publish a report with reason `unresolved-claim`
([assertions](assertions.md#report)) carrying the claim, and when it has them the offer and the seller's resolution.
Anyone can check that the claim is the buyer's, about that seller's job, and what the seller promised and answered.
It cannot prove that the problem was real: clients weigh it like any other report, by who signed it. The report
publishes the job, its input included, so a buyer with private input SHOULD think before escalating.
