# Transport

Envelopes are transport-independent. Version 1 runs over HTTPS between pinned peers, and optionally over libp2p.

## HTTP routes

| Route | Who | Returns |
| --- | --- | --- |
| `GET /v1/listings` | any peer | the node's own live signed listings |
| `GET /v1/referrals` | any peer | listings the node chose to refer, already verified |
| `GET /v1/reports` | any peer | the node's own signed reports |
| `POST /v1/jobs` | buyers | a job stream ([jobs](jobs.md)) |
| `POST /v1/claims` | buyers | the resolution of a problem report, or `202` while pending ([claims](claims.md)) |
| `GET /v1/market`, `POST /v1/market` | anyone | optional: other sellers' offers, and how a seller gets listed ([below](#market-directory)) |
| `/local/*` | loopback only | the node's own client API (catalog, bids, reports, trust lists); not part of the peer protocol |

Peers outside loopback MUST use HTTPS. A client pins either the peer's certificate or `public` (system CAs and host
name check, for sellers behind a TLS-terminating tunnel). Everything that matters is signed either way.

A node MUST NOT relay anything it has not verified, and MAY refuse to relay anything (no obligation to relay).

## Market directory

Optional. A node MAY run a directory, so that buyers find sellers they do not know yet. A directory is a convenience
and never an authority: anyone can run one, a seller MAY announce itself to several, and no buyer or seller needs one.

- **Announce:** `POST /v1/market` with `{"origin": "https://HOST:PORT"}`. The directory reads `GET /v1/listings` at that
  origin and lists each live offer whose signature verifies and whose `origin` is the announced one. It answers `200`
  with `{"listed": [{"listingId", "service", "expiresAt"}]}`, or an error: `400 invalid_origin`, `403 not_listed_here`,
  `422 origin_not_readable`, `422 no_live_offers`, `429 busy`, `429 market_full`. Announcing again refreshes the entry;
  a seller SHOULD do so every 10 minutes and when its offers change.
- **Read:** `GET /v1/market`, optionally with `?service=ID` and `?seller=KEY`, answers an array of listing envelopes
  exactly as the sellers signed them. The answer is at most 1 MiB; a directory that has more to show takes turns between
  origins, so one seller cannot crowd out the others.

A directory outside loopback MUST refuse origins that are not public HTTPS (loopback, private and link-local addresses,
also when a DNS name resolves to one), MUST NOT tell the announcer why an origin could not be read, and SHOULD re-read
listed origins and drop those that stop answering. It MAY refuse any seller, and MAY limit how many offers it lists per origin.

A buyer MUST check every listing itself, as if it came from a stranger, because it did. It sends the job to the `origin`
in the listing, over HTTPS with system CAs, and pays the seller directly. A buyer SHOULD choose such a seller by its key
and not only by service ID and price: a service ID is free text, and anyone can offer the same one for less.

## libp2p (optional)

GossipSub topics, one signed envelope per message:

| Topic | Content |
| --- | --- |
| `/silkbroad/listings/1/<service ID>` | live listings for that service only |
| `/silkbroad/reports/1` | reports |
| `/silkbroad/trust-lists/1` | trust lists (newest per curator) |

Peers forward only messages that verify and are live, on the right topic; invalid senders lose score.
On each new connection a node MAY pull the peer's current set with the request/response protocols
`/silkbroad/catalog-sync/1`, `/silkbroad/reports-sync/1` and `/silkbroad/trust-lists-sync/1`.
Jobs of any service MAY also run over libp2p on the stream protocol `/silkbroad/job/1.0.0`, with inline input
only: the buyer writes one job envelope and half-closes, the seller answers with the same frames as over HTTP, one per line.
When the offer has `details.payment`, the buyer writes after the envelope one newline (0x0A) and the
`x-silkbroad-payment` value ([payment](payment.md#header)): 1 to 1,024 bytes in 0x21-0x7E, nothing after it. The seller
checks it exactly like the HTTP header and closes the stream without a frame when it is missing or refused (the HTTP
status has no libp2p form). A job that presents a subscription pass instead of a payment
([billing](billing.md#subscriptions)) writes after the envelope one newline and one line `pass=<value>`, where value
is the `x-silkbroad-pass` value (1 to 4,096 base64url characters), nothing after it; payment values never contain
`=`, so the two cannot be confused. The seller checks it exactly like the HTTP header and closes the stream without a
frame when it is refused (including `pass_exhausted`). Where HTTP would send `x-silkbroad-credit`, the seller writes before the first frame one
line `credit=<atoms>` (decimal, no leading zeros, at most 2^53 − 1); the buyer treats it exactly like that header. Every
other line MUST be a signed frame. The seller MUST check
that the stream's remote peer ID is the peer ID of the job's signer. It takes such jobs from pinned buyers, and from
any buyer on an offer that lists `details.routes` ([listings](listings.md#libp2p-routes)); a buyer dials one of those
routes. Until v1.2, a seller MUST also serve the same stream under its former name
`/silkbroad/signed-inference/1.0.0`, and a buyer SHOULD offer both names (new first) when it opens the stream. Tunnel offers run on
`/silkbroad/tunnel/1.0.0` ([delivery](delivery.md#tunnel-delivery)).

Problem reports MAY run on `/silkbroad/claim/1.0.0` ([claims](claims.md#asking-and-answering)): the buyer writes one
claim envelope and half-closes; the seller writes one line, the resolution envelope or `pending`, or closes the
stream with no line to refuse. The seller MUST check that the remote peer ID is the peer ID of the claim's signer,
and takes claims from any buyer that it took the job from.
