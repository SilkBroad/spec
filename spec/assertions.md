# Signed assertions: reports, trust lists, attestations

Anyone may sign a statement about a peer, a listing or a delivered job. A signature identifies who said it, not that
it is true. There is no moderation authority: each client decides whom to listen to.

## Report

```json
{ "subjectType": "peer", "subject": "<public key>", "reason": "spam", "issuedAt": 1765700000, "expiresAt": 1766304800 }
```

- `subjectType`: `peer` (subject = public key) or `listing` (subject = listing envelope ID).
- `reason`: `abuse`, `fraud`, `prohibited-service` (severe), `spam`, `low-quality`, `overcharged`,
  `unresolved-claim` (mild).
- `overcharged` reports name a peer and add `"receipt": <receipt envelope signed by that peer>` as evidence; the
  report may then be up to 32 KiB.
- `unresolved-claim` reports name a peer (the job's seller) and add `"claim": <claim envelope signed by the
  reporter>` ([claims](claims.md)), and optionally `"offer": <the job's offer envelope>` and
  `"resolution": <that seller's resolution of the claim>`. They are for claims the seller declined or left
  unanswered; a report whose resolution is `refunded` or `credited` is invalid. Up to 32 KiB.
- Lifetime at most 7 days.

## Trust list

A curator's signed list of reporter keys:

```json
{ "trusted": ["<key>", "…"], "issuedAt": 1765700000, "expiresAt": 1768292000 }
```

1–16 distinct keys, lifetime at most 30 days. A trust list counts only for a client that names its curator.
Lists never chain, and there are no default trusted keys.

## Attestation

A reviewer's verdict on one delivered job, made from the buyer's job, the output and the seller's receipt:

```json
{
  "receiptId": "<receipt envelope ID>",
  "seller": "<seller key>",
  "requestHash": "<job ID>",
  "outputHash": "<output hash>",
  "method": "json-object-v1",
  "passes": true,
  "score": null,
  "evidence": null
}
```

- The signer MUST NOT be the seller.
- `requestHash`, `outputHash` MUST equal the receipt's; `receiptId` is the receipt's envelope ID.
- `method`: `^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$`, any method name. `json-object-v1` passes when the output is a JSON object.
- `score`: integer 0–100 or `null`; `evidence`: a 64-hex hash or `null`.

A review is an ordinary paid job whose input is the job, output and receipt; the protocol adds no fee split for it.

## Ranking (informative)

The reference client scores a seller from reports and attestations of trusted signers only, once per signer:
severe report −2, mild −1, failed attestation −1, passed +1. It ranks by score then price, and hides at −2 or
below only when asked. Clients MAY rank differently; this is not part of validity.
