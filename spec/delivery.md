# Delivery modes

Every offer says how its result reaches the buyer.

| Mode | `details.delivery` | The job stream carries | Then |
| --- | --- | --- | --- |
| on-protocol | absent | the result itself, as signed chunks | nothing: the job is the service |
| side | `"side"` | an access grant sealed to the buyer | buyer and seller (or the seller's upstream) talk directly |
| tunnel | `"tunnel"` | raw bytes both ways to a destination the seller allows | nothing: the receipt counts the bytes |

On-protocol fits replies, API responses, streams and small files (up to the offer's `maxOutputBytes`, at most
64 KiB). Side delivery fits access to resources: API keys, endpoints with tokens, cluster or VM credentials,
activation codes, signed download URLs.

A buyer that did not ask for side or tunnel delivery MUST NOT take a side or tunnel offer.

## Side delivery

1. The buyer makes a one-time X25519 key pair and puts its public key, base64url (32 bytes), in the job input as
   `grantKey`.
2. The seller produces one JSON grant, at most 2,048 bytes: `{ "kind": "...", "expiresAt": <unix seconds>, ... }`.
3. The seller seals it to `grantKey`; the stream's output is the JSON text of the sealed box (any member order):

```json
{ "v": 1, "epk": "<ephemeral X25519 public key>", "nonce": "<12 bytes>", "sealed": "<ciphertext || 16-byte tag>" }
```

All binary members are base64url without padding. Sealing:

```text
shared = X25519(ephemeral private, grantKey)
key    = HKDF-SHA256(ikm = shared, salt = epk || grantKey, info = "silkbroad/sealed-grant/v1", length = 32)
sealed = AES-256-GCM(key, nonce, canonical(grant)) || tag
```

4. The receipt's `outputHash` covers the sealed box, so relays and logs see only ciphertext. The buyer checks the
   hash and opens the grant.

A side offer's price pays for issuing the grant. Use after that is metered and billed by the seller through later
jobs or sessions ([billing](billing.md)).

## Tunnel delivery

A tunnel sells bandwidth: the seller relays bytes between the buyer and a network destination, metered by bytes.
It runs only over libp2p, on the stream protocol `/silkbroad/tunnel/1.0.0`, between peers pinned to each other or,
when the tunnel offer lists `details.routes`, from any buyer (open admission, [listings](listings.md#libp2p-routes)).
The seller MUST check that the stream's remote peer ID is the peer ID of the job's signer.

- The offer's service is `net/tunnel-v1`, `details.delivery` is `"tunnel"`, and its terms are metered with `per`
  `unit:byte`, `unit:kib` (1,024 bytes) or `unit:mib` (1,048,576 bytes). `details.maxSeconds` bounds a tunnel's life.
- One tunnel is one job. Its input is exactly `{ "host": "...", "port": N }`: host a lowercase DNS name (1–253 of
  `a-z 0-9 . -`) or dotted IPv4, port 1–65535. The seller dials only destinations it chose to allow and refuses
  the rest; the protocol has no destination list.

Frames on the stream: a 4-byte big-endian length L (1 to 65,537), then L bytes: a 1-byte type and the payload.

| Type | Name | From | Payload |
| --- | --- | --- | --- |
| 1 | JOB | buyer, first frame | the canonical signed job |
| 2 | DATA | both | up to 65,536 raw bytes |
| 3 | END | buyer | empty: the buyer will send no more bytes |
| 4 | RECEIPT | seller, last frame | the canonical signed receipt |
| 5 | ERROR | seller, instead of a tunnel | UTF-8 reason; the job was refused and nothing is billed |
| 6 | PAYMENT | buyer, second frame | the `x-silkbroad-payment` value ([payment](payment.md)); exactly when the offer has `details.payment` |

The seller relays until the destination or the buyer closes, `maxSeconds` pass, or the next bytes would pass the
cap (`floor(maxCredits / price)` units; bytes past it are dropped). Then it sends the receipt:

- `usage = { per, quantity }` with `quantity = ceil((up + down) / unit bytes)`, where up and down are the bytes it
  relayed each way, and `simulatedCharged = price × quantity` (the usual metered charge rules, [billing](billing.md)).
- `outputHash` = SHA-256 (hex) of the bytes it sent down, in order.

A paid tunnel offer carries `details.payment` like any offer. The buyer then sends PAYMENT right after JOB, and the
seller checks it before dialing anything (ERROR and nothing billed if it is missing or invalid). The payment MAY lower
the cap: the seller relays at most what the authorization or the buyer's prepaid balance covers, whichever of that and
`maxCredits` is smaller. It records the tunnel as delivered, billing `simulatedCharged`, before it sends the receipt;
a tunnel that ends without a receipt sent is undelivered and MUST NOT be settled. A seller MUST refuse a PAYMENT frame
on an unpaid offer.

The buyer checks the receipt as usual, that `outputHash` matches the bytes it received, and that `quantity` is at
most `ceil((bytes it wrote + bytes it received) / unit bytes)`.
