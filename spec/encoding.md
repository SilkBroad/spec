# Encoding, keys and envelopes

## Canonical JSON

Every signed object and every hashed object is encoded as **canonical JSON**, UTF-8, with no BOM and no whitespace:

- Objects: members sorted by key in ascending UTF-16 code-unit order (JavaScript `Array.prototype.sort` on keys),
  written `{"a":1,"b":2}`. Keys are unique.
- Strings: must be well-formed Unicode (no lone surrogates). Escaped exactly as ECMAScript `JSON.stringify`:
  `\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`, other code points below U+0020 as `\u00xx` (lower-case hex);
  everything else, including non-ASCII, written literally.
- Numbers: integers only, within ±(2^53 − 1). No fractions, exponents, `-0`, NaN or infinities.
- `true`, `false`, `null` and arrays as in JSON.

A receiver MUST reject a message whose bytes are not exactly the canonical encoding of the value they parse to
(`non-canonical JSON`), and any message above its size limit before parsing. Signed envelopes are limited to
**8,192 bytes** (`MAX_MESSAGE`) unless a section says otherwise.

`hash(x)` below means the lower-case hex SHA-256 of `canonical(x)`.

## Keys

Identities are **Ed25519** key pairs. A public key is written as the raw 32-byte key in base64url without padding
(43 characters). Receivers MUST reject any other length or a non-canonical base64url form. There is no registry:
a key is an identity because it signs.

Settlement keys (for example an EVM address) are separate from identity keys.

## Envelope

Every protocol message is an envelope with exactly these members:

```json
{ "version": 1, "kind": "listing", "publicKey": "<signer>", "body": { ... }, "signature": "<base64url>" }
```

- `version`: `1`.
- `kind`: one of `listing`, `job`, `chunk`, `usage`, `pass`, `receipt`, `report`, `attestation`, `trust-list`,
  `claim`, `resolution`.
- `publicKey`: the signer.
- `body`: the kind's body, defined in the other documents. Unknown or missing body members make the envelope invalid,
  unless a document lists a member as optional.
- `signature`: Ed25519 signature (64 bytes, base64url without padding) over

```text
"SilkBroad protocol envelope v1\n" || canonical({ version, kind, publicKey, body })
```

A receiver checks, in order: exactly the five members; `version` is 1; `kind` is the expected kind; the signer is the
expected one when the context names one (for example the seller pinned for a stream); the signature verifies; then
the body rules.

## IDs

- **Envelope ID**: `hash(envelope)`, over the whole signed envelope including `signature`. Used as `offerId`,
  `requestHash` (the ID of a job), `receiptId`, `claimId` and listing IDs in reports.
- **Input hash**: `hash(input)` for detached job input.
- **Output hash**: lower-case hex SHA-256 of the raw concatenated output bytes (not canonical JSON).

## Time

Times are integer Unix seconds. A body with a lifetime carries `issuedAt` and `expiresAt` and is valid at time `now` when:

```text
1 <= issuedAt <= now + 5          (5 s clock skew)
issuedAt < expiresAt <= issuedAt + TTL
expiresAt > now
```

`TTL` is set per kind: listings 1,800 s, jobs 30 s by default (up to the offer's `maxSeconds`, at most 600 s),
reports and claims 7 days, trust lists 30 days.

## Service IDs

A service ID names what is sold, as `family/name-vN`: lower-case, matching
`^[a-z][a-z0-9-]*/[a-z][a-z0-9-]*-v[1-9][0-9]*$`, at most 64 bytes (for example `inference/prompt-v1`). Services are
defined outside this protocol (by connectors); every service ID in this spec is an example.
A service defines its own input and output. Changing them means a new `-vN`, never a new protocol version.
