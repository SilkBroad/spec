# Payment

Payment is replaceable: an offer names a scheme in `details.payment`, and an offer without it is unpaid. The protocol
never holds funds, and no SilkBroad contract or facilitator is needed. Version 1 defines one scheme; the optional
[review escrow](#review-escrow) routes that scheme's payment through a contract that has no owner.

## `exact-eip3009`

One EIP-3009 `transferWithAuthorization` on an existing token, bound to one signed job. Tokens move buyer to seller
directly; the seller submits the authorization only after the job is delivered.

### Offer terms

```json
"payment": {
  "scheme": "exact-eip3009",
  "chainId": 84532,
  "token": "0x…",
  "name": "SilkBroad Test Dollar",
  "version": "2",
  "payTo": "0x…",
  "atomsPerCredit": 1000,
  "prepayJobs": 10
}
```

`token` and `payTo` are checksummed EVM addresses; `name` and `version` are the token's EIP-712 domain;
`atomsPerCredit` (1–1,000,000) converts credits to token atoms; `prepayJobs` (2–1,000, optional) allows batching
on fixed-price offers; `maxDeposit` (1–1,000,000,000 atoms, optional) allows [metered deposits](#metered-deposits) on
metered offers. An offer carries at most one of the two.

### Authorization

The buyer signs EIP-712 `TransferWithAuthorization(from, to, value, validAfter, validBefore, nonce)` under the domain
`{ name, version, chainId, verifyingContract: token }` with:

```text
to          = payTo
value       = price × atomsPerCredit × jobs        (jobs = 1 unless prepaying; = deposit for a metered deposit)
validAfter  = 0
validBefore = now + 3600 (the seller refuses more than now + 7200)
nonce       = keccak256(utf8("SilkBroad exact payment v1\n" || requestHash))
```

The nonce binds the payment to the job, so the token itself refuses paying one job twice.

### Header

`x-silkbroad-payment: base64url(JSON)`, at most 1,024 characters, where JSON is one of:

```json
{ "from": "0x…", "validBefore": 1765703600, "signature": "0x<65 bytes>" }
{ "from": "0x…", "validBefore": 1765703600, "signature": "0x<65 bytes>", "jobs": 5 }
{ "from": "0x…", "validBefore": 1765703600, "signature": "0x<65 bytes>", "deposit": 50000 }
{ "credit": true }
```

The seller verifies the signature against its own offer terms before running anything, records it, and refuses a
job or nonce it has seen. It submits the transfer only after the receipt is journaled as delivered. An
authorization for an undelivered job is never submitted.

### Prepaid credit

If the offer has `prepayJobs` K, a buyer MAY sign one authorization for `jobs = n <= K`. That job runs on it; the next
n − 1 jobs from the **same buyer key** send `{ "credit": true }` and draw `price × atomsPerCredit` each from the
prepaid balance. One on-chain transfer pays n jobs; the buyer risks at most n − 1 prepaid jobs and the seller extends
no credit. The seller reports the remaining balance in `x-silkbroad-credit` on every job of such an offer; a buyer
SHOULD trust that value over its own count. A job that fails gives its draw back.

The receipt of a paid job carries `"settlement": "exact-eip3009"`.

### Metered deposits

A metered offer (`terms.per` set, [billing](billing.md)) only knows its charge after delivery, so it is paid from a
deposit. If the offer has `maxDeposit` D, the buyer signs one authorization of `deposit` atoms, with
`price × atomsPerCredit <= deposit <= D`, and sends it with the job. Later jobs from the **same buyer key** send
`{ "credit": true }`.

- The seller MUST refuse, with `402` before running anything, a deposit outside those bounds and a credit job when no
  deposit of that buyer key has one unit (`price × atomsPerCredit`) left.
- A job's limit is the buyer key's whole remaining deposit (on a credit job: the oldest delivered deposit that still
  covers one unit), in credits: `floor(atoms / atomsPerCredit)`. The seller lowers the job's cap to that limit and
  stops there like at any cap ([billing](billing.md#charge-rules-what-a-buyer-checks)).
- On delivery the receipt's `simulatedCharged × atomsPerCredit` is spent from the deposit; the rest stays credit for
  the next job. A job that fails spends nothing.
- The seller submits the whole deposit once its first job is delivered, and never for an undelivered job.
- Every response of such an offer carries `x-silkbroad-credit`: the atoms held for this job before its charge. A
  buyer keeps that value minus the receipt's charge as its balance.

Paid tunnels use the same deposit in their PAYMENT frame ([delivery](delivery.md#tunnel-delivery)).

## Review escrow

Optional: pay only if a review passes (SilkBroad/silkbroad#48). A one-job `exact-eip3009` payment goes into a
[ReviewEscrow](https://github.com/SilkBroad/contracts/blob/main/src/ReviewEscrow.sol) contract instead of to `payTo`.
A reviewer the seller accepts signs a verdict: pass releases it to `payTo`, fail refunds the buyer, and after the
deadline with no verdict anyone can refund the buyer. The contract has no owner and no fee.

### Offer terms

A fixed-price paid offer MAY add to `details.payment`:

```json
"escrow": {
  "contract": "0x…",
  "reviewers": ["0x…"],
  "maxSeconds": 86400
}
```

`contract` is a ReviewEscrow on `chainId`; `reviewers` (1–16 checksummed addresses) are the verdict signers the seller
accepts, so a buyer cannot name itself; `maxSeconds` (600–604,800) bounds the escrow deadline.

### Payment

The buyer adds `"escrow": { "reviewer": "0x…", "deadline": <unix seconds> }` to the payment JSON (no `jobs`,
`deposit` or `credit`). With these terms:

```text
terms     = (token, from, payTo, reviewer, value, deadline, requestHash)   value = price × atomsPerCredit
escrowId  = keccak256(abi.encode(terms))        (address ×4, uint256, uint64, bytes32; ReviewEscrow.escrowIdOf)
```

the buyer signs the authorization with `to = contract` and `nonce = escrowId`. The seller MUST refuse, with `402`
before running anything, a reviewer not in its list or a deadline outside `now + 600 … now + maxSeconds`. After the
receipt is journaled as delivered, the seller submits `open(terms, authorization)`, never for an undelivered job.

### Verdict

A review offer whose `details.verdictSigner` is a checksummed address signs escrow verdicts. Its review input MAY
carry `"escrow": { "chainId", "contract", "token", "buyer", "seller", "value", "deadline" }` (`seller` is the payTo
address, `value` and `deadline` integers). The reviewer computes `escrowId` from those terms with
`reviewer = verdictSigner` and `requestHash` = the reviewed job's ID, so a verdict only ever settles the escrow of
the job it reviewed. Its output is then the canonical JSON

```json
{ "attestation": { … }, "escrowId": "0x…", "verdict": "0x<65 bytes>" }
```

where `verdict` is an EIP-712 signature by `verdictSigner` of `Verdict(bytes32 escrowId, bool pass)`, `pass` =
the attestation's `passes`, under the domain `{ name: "SilkBroad ReviewEscrow", version: "1", chainId,
verifyingContract: contract }`. Anyone may submit it with `settle(escrowId, pass, v, r, s)`; the buyer usually does.
