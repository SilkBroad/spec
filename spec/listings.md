# Listings: offers and bids

A listing is a signed, expiring advertisement. Sellers publish **offers**; buyers MAY publish **bids** (advertised
demand, which implies no collateral). Listings are free and anyone may publish them.

## Body

The service and `details` in this example are illustrative: the protocol defines no services
([encoding](encoding.md#service-ids)).

```json
{
  "side": "offer",
  "service": "inference/prompt-v1",
  "origin": "https://seller.example:443",
  "terms": { "unit": "simulated-credit/job", "price": 3 },
  "details": { "offerNonce": "…", "maxSeconds": 120 },
  "issuedAt": 1765700000,
  "expiresAt": 1765701800
}
```

| Member | Rule |
| --- | --- |
| `side` | `offer` or `bid` |
| `service` | a service ID ([encoding](encoding.md#service-ids)) |
| `origin` | where the signer takes jobs: `https://HOST:PORT` (public IPv4 or DNS name), or `http(s)://127.0.0.1:PORT` for loopback only. Plain HTTP never leaves loopback. At most 270 bytes |
| `terms` | price terms, see [billing](billing.md). Offers carry `price`, bids carry `indicativeMax` |
| `details` | a JSON object, at most 2,048 bytes canonical. Service-specific members plus the protocol members below |
| `issuedAt`, `expiresAt` | lifetime, TTL at most **1,800 s** |

A seller SHOULD re-sign a live offer every 900 s or when it changes. A receiver drops expired listings.

## Protocol members of `details`

All optional. A receiver that does not understand a member MUST treat the offer as not matching what it wants,
rather than ignore a constraint. There are four exceptions. `routes` is a transport hint: a receiver that does not use
libp2p ignores it and reaches the signer at `origin`. `capacity` limits only the seller: a receiver that does not
understand it may ignore it and at worst is refused with `429`. `claims` is a promise by the seller only: a receiver
that does not understand it may ignore it. `description` and `exampleInput` only inform.

| Member | Meaning |
| --- | --- |
| `offerNonce` | random hex, makes each offer ID unique |
| `maxSeconds` | integer 1–600: how long a job for this offer may live (default 30) |
| `maxPromptBytes` | largest input the seller accepts |
| `maxOutputBytes` | largest output, default 4,096, at most 65,536 (256 chunks × 256 bytes) |
| `step` | session interval in seconds, 1–600, for per-second offers ([billing](billing.md#sessions)) |
| `period` | subscription length in seconds, for per-period offers ([billing](billing.md#subscriptions)) |
| `passJobs` | integer 1–1,000,000: the most jobs one pass covers, for per-period offers ([fair use](billing.md#fair-use)) |
| `delivery` | `side` for side delivery, `tunnel` for a byte tunnel; absent means on-protocol ([delivery](delivery.md)) |
| `payment` | payment terms; absent means the offer is unpaid ([payment](payment.md)) |
| `routes` | libp2p addresses where the signer takes jobs, see [below](#libp2p-routes) |
| `capacity` | how much the seller can take now, see [below](#capacity) |
| `claims` | the seller's refund policy for problem reports ([claims](claims.md#refund-policy)) |
| `description` | what the offer sells, for people and agents: plain text, 1–300 bytes. Written by the seller, so untrusted |
| `exampleInput` | a JSON object of at most 512 bytes canonical that the service accepts as job input |
| `quoteRequired`, `quoteAcceptanceRequired` | `true` when jobs need a prior signed quote (negotiated pricing) |

## libp2p routes

`details.routes` is an array of 1–4 distinct libp2p multiaddrs, each at most 256 bytes, that end in
`/p2p/<peer ID of the signer>`. The peer ID is the libp2p identity of the listing's Ed25519 key: base58btc of the
identity multihash `00 24` + protobuf `08 01 12 20` + the 32-byte public key (it starts with `12D3KooW`). A route
through a circuit relay names the relay first: `.../p2p/<relay>/p2p-circuit/p2p/<signer>`. A receiver drops a route
that names another peer ID as the destination, and MAY skip address forms it does not dial.

An offer with `routes` takes libp2p jobs from any buyer (open admission, [transport](transport.md#libp2p-optional)).
Without `routes`, a seller takes libp2p jobs only from buyers it pinned. `origin` stays required either way.

## Capacity

A seller MAY state how much it can sell, so buyers see it and the seller is never sold more than it has:

```json
"capacity": { "concurrent": 8, "available": 500 }
```

At least one member, no others:

| Member | Meaning |
| --- | --- |
| `concurrent` | integer 1–1,024: the most jobs (sessions, tunnels) the seller runs at once for this offer |
| `available` | integer 0–10^15: how many more units the seller will sell under this offer, counted in the offer's `per` (jobs for a fixed price, seconds, periods or `unit:NAME`), as of `issuedAt`. `0` means sold out |

Capacity is the seller's own statement and limit, not a promise: other buyers may take it first.

- The seller refuses a job beyond `concurrent` with `429 busy`, and a job when nothing is left with
  `429 sold_out` ([jobs](jobs.md#request)). It never sells more than `available` units: a metered job may use
  only what is left when it starts, and stops there with a receipt for what was delivered
  ([billing](billing.md#charge-rules-what-a-buyer-checks)). On a per-period offer a pass counts one unit when it is
  sold; jobs on a pass count none.
- When capacity changes, the seller re-signs the offer, at most once every 10 s, so the advertised value trails
  the real one by a few seconds. A seller that never runs out does not state `available`.
- A buyer SHOULD skip an offer with `available: 0`, and SHOULD expect `429` on an offer whose capacity has just
  run out.

## Selection

There is no global order book. Each buyer collects listings (from peers it pins, from referrals, or from gossip),
checks every one, and chooses locally, for example by its own ranking of reports and attestations
([assertions](assertions.md)), then price. A buyer never takes an offer whose terms, delivery mode or billing
type it did not ask for.
