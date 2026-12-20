// SPDX-License-Identifier: Apache-2.0
// Regenerates vectors/valid, vectors/invalid and vectors/index.json. Deterministic: Ed25519 signatures are,
// and keys come from fixed labels. Run: node vectors/generate.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { canonical, hash, peerID, sha256, sign, testKey } from './lib.mjs';

const dir = new URL('./', import.meta.url);
const seller = testKey('seller'), buyer = testKey('buyer'), reviewer = testKey('reviewer'), curator = testKey('curator');
const T = 1765700000; // fixed time; every vector is checked at NOW
const NOW = T + 10;
const valid = [], invalid = [];
const add = (list, name, env, note, raw) => list.push({ name, env, note, raw });

const offer = sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit/job', price: 3 }, details: { offerNonce: '00112233445566778899aabbccddeeff' },
  issuedAt: T, expiresAt: T + 1800 }, seller);
add(valid, 'listing-offer-fixed', offer, 'Fixed-price offer');
const metered = sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit', per: 'unit:token', price: 2 }, details: { maxOutputBytes: 8192, offerNonce: 'ffeeddccbbaa99887766554433221100' },
  issuedAt: T, expiresAt: T + 1800 }, seller);
add(valid, 'listing-offer-metered', metered, 'Metered offer, per unit:token');
add(valid, 'listing-bid', sign('listing', { side: 'bid', service: 'inference/prompt-v1', origin: 'https://buyer.example:443',
  terms: { unit: 'simulated-credit/job', indicativeMax: 5 }, details: {}, issuedAt: T, expiresAt: T + 600 }, buyer), 'Bid (advertised demand)');

const job = sign('job', { requestId: '0123456789abcdef0123456789abcdef', offerId: hash(metered), seller: seller.id,
  service: 'inference/prompt-v1', maxCredits: 10, input: { prompt: 'Say hi to the café ☕' }, issuedAt: T, expiresAt: T + 30 }, buyer);
add(valid, 'job-inline', job, 'Job with inline input for the metered offer');
const bigInput = { prompt: 'x'.repeat(5000) };
add(valid, 'job-detached', sign('job', { requestId: 'fedcba9876543210fedcba9876543210', offerId: hash(offer), seller: seller.id,
  service: 'inference/prompt-v1', maxCredits: 3, inputHash: hash(bigInput), issuedAt: T, expiresAt: T + 30 }, buyer),
  'Job with detached input; inputHash = hash({"prompt":"x" repeated 5000 times})');

const requestHash = hash(job);
const pieces = ['Hi', ' there', '!'];
pieces.forEach((text, seq) => add(valid, `chunk-${seq}`, sign('chunk', { requestHash, seq, text }, seller), `Chunk ${seq} of the job-inline stream`));
add(valid, 'receipt-metered', sign('receipt', { requestHash, seq: 3, outputHash: sha256(Buffer.from(pieces.join(''))),
  simulatedCharged: 6, usage: { per: 'unit:token', quantity: 3 }, settlement: 'local-simulation-only' }, seller),
  'Receipt: 3 tokens x price 2 = 6 credits, cap 10');
add(valid, 'usage-session', sign('usage', { requestHash, step: 2, usage: { per: 'second', quantity: 20 }, simulatedCharged: 20 }, seller),
  'Interim session usage frame (shape only)');
add(valid, 'pass', sign('pass', { requestHash, buyer: buyer.id, service: 'inference/prompt-v1', issuedAt: T, expiresAt: T + 3600 }, seller),
  'Subscription pass for one hour');
const receipt = valid.find(v => v.name === 'receipt-metered').env;
add(valid, 'report-overcharged', sign('report', { subjectType: 'peer', subject: seller.id, reason: 'overcharged', receipt,
  issuedAt: T, expiresAt: T + 7 * 86400 }, buyer), 'Overcharged report carrying the disputed receipt', true);
add(valid, 'trust-list', sign('trust-list', { trusted: [buyer.id, reviewer.id], issuedAt: T, expiresAt: T + 30 * 86400 }, curator), 'Trust list');
add(valid, 'attestation', sign('attestation', { receiptId: hash(receipt), seller: seller.id, requestHash, outputHash: receipt.body.outputHash,
  method: 'json-object-v1', passes: false, score: null, evidence: null }, reviewer), 'Failed json-object-v1 review ("Hi there!" is not a JSON object)');
const tunnelOffer = sign('listing', { side: 'offer', service: 'net/tunnel-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit', per: 'unit:kib', price: 1 }, details: { delivery: 'tunnel', maxSeconds: 300 },
  issuedAt: T, expiresAt: T + 1800 }, seller);
add(valid, 'listing-offer-tunnel', tunnelOffer, 'Tunnel offer, 1 credit per KiB relayed');
const tunnelJob = sign('job', { requestId: '00ff00ff00ff00ff00ff00ff00ff00ff', offerId: hash(tunnelOffer), seller: seller.id,
  service: 'net/tunnel-v1', maxCredits: 64, input: { host: 'example.com', port: 443 }, issuedAt: T, expiresAt: T + 300 }, buyer);
add(valid, 'job-tunnel', tunnelJob, 'Tunnel job to example.com:443, cap 64 KiB');
add(valid, 'receipt-tunnel', sign('receipt', { requestHash: hash(tunnelJob), seq: 1, outputHash: sha256(Buffer.from('HTTP/1.1 200 OK\r\n\r\n')),
  simulatedCharged: 2, usage: { per: 'unit:kib', quantity: 2 }, settlement: 'local-simulation-only' }, seller),
  'Tunnel receipt: 1,500 bytes up + 19 down = 2 KiB; outputHash covers the bytes sent down');

const relay = testKey('relay');
add(valid, 'listing-offer-routes', sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit/job', price: 3 }, details: { offerNonce: '0f1e2d3c4b5a69788796a5b4c3d2e1f0', routes: [
    `/dns4/seller.example/tcp/443/wss/p2p/${peerID(seller.id)}`,
    `/dns4/relay.example/tcp/443/wss/p2p/${peerID(relay.id)}/p2p-circuit/p2p/${peerID(seller.id)}`] },
  issuedAt: T, expiresAt: T + 1800 }, seller), 'Offer with libp2p routes (direct and via a relay): open admission over libp2p');
add(valid, 'listing-offer-subscription', sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit', per: 'period', price: 50 }, details: { offerNonce: '8899aabbccddeeff0011223344556677', period: 3600, passJobs: 100 },
  issuedAt: T, expiresAt: T + 1800 }, seller), 'Subscription offer: one-hour pass covering at most 100 jobs (fair use)');
add(valid, 'listing-offer-metered-paid', sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit', per: 'second', price: 1 }, details: { offerNonce: '1029384756afbecd1029384756afbecd', step: 10,
    payment: { scheme: 'exact-eip3009', chainId: 84532, token: '0x4ed1ff679e295d36aF42a40087878bCE203062AC', name: 'SilkBroad Test Dollar',
      version: '2', payTo: '0xa5027D273FDCc75aa300fB4164b10B8daC8b99F4', atomsPerCredit: 1000, maxDeposit: 60000 } },
  issuedAt: T, expiresAt: T + 1800 }, seller), 'Paid metered offer (per second): buyers pay from a deposit of at most 60,000 atoms');
add(valid, 'listing-offer-escrow', sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit/job', price: 3 }, details: { offerNonce: '5a5b5c5d5e5f60616263646566676869',
    payment: { scheme: 'exact-eip3009', chainId: 84532, token: '0x7C2C473fE8587491E8c1aCB74C30BB9ed022e620', name: 'SilkBroad Test Dollar',
      version: '2', payTo: '0xa5027D273FDCc75aa300fB4164b10B8daC8b99F4', atomsPerCredit: 1000,
      escrow: { contract: '0xDA51D1d69E7B6d53EC3d93889E0d71a05c95fC43', reviewers: ['0x89C81dC6d970861106e82b5687125E3267eBa465'], maxSeconds: 86400 } } },
  issuedAt: T, expiresAt: T + 1800 }, seller), 'Paid offer that also takes review escrow: one accepted reviewer, deadline at most one day');

add(valid, 'listing-offer-capacity', sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit', per: 'unit:token', price: 2 }, details: { offerNonce: '7a6b5c4d3e2f10011223344556677889',
    capacity: { concurrent: 8, available: 500 } },
  issuedAt: T, expiresAt: T + 1800 }, seller), 'Offer with capacity: at most 8 jobs at once and 500 more tokens for sale');

// Problem reports and refunds (spec/claims.md).
const paidOffer = sign('listing', { side: 'offer', service: 'inference/prompt-v1', origin: 'https://seller.example:443',
  terms: { unit: 'simulated-credit/job', price: 3 }, details: { offerNonce: '3c4d5e6f708192a3b4c5d6e7f8091a2b',
    payment: { scheme: 'exact-eip3009', chainId: 84532, token: '0x4ed1ff679e295d36aF42a40087878bCE203062AC', name: 'SilkBroad Test Dollar',
      version: '2', payTo: '0xa5027D273FDCc75aa300fB4164b10B8daC8b99F4', atomsPerCredit: 1000, prepayJobs: 10 },
    claims: { window: 604800, refund: 'full' } },
  issuedAt: T, expiresAt: T + 1800 }, seller);
add(valid, 'listing-offer-claims', paidOffer, 'Paid offer with a refund policy: full refunds on claims within 7 days of the job');
const paidJob = sign('job', { requestId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', offerId: hash(paidOffer), seller: seller.id,
  service: 'inference/prompt-v1', maxCredits: 3, input: { prompt: 'Reply with a JSON object' }, issuedAt: T, expiresAt: T + 30 }, buyer);
add(valid, 'job-paid', paidJob, 'Job for the paid offer, cap 3 credits (3,000 atoms)');
const paidReceipt = sign('receipt', { requestHash: hash(paidJob), seq: 1, outputHash: sha256(Buffer.from('Sure!')),
  simulatedCharged: 3, settlement: 'exact-eip3009' }, seller);
add(valid, 'receipt-paid', paidReceipt, 'Receipt of the paid job: output "Sure!", charged 3 credits');
const claim = sign('claim', { job: paidJob, receipt: paidReceipt, problem: 'wrong-output', note: 'Asked for a JSON object, got plain text.',
  refund: 3000, issuedAt: T, expiresAt: T + 7 * 86400 }, buyer);
add(valid, 'claim-wrong-output', claim, 'Buyer claims wrong output and asks the full 3,000 atoms back', true);
add(valid, 'resolution-refunded', sign('resolution', { claimId: hash(claim), requestHash: hash(paidJob), outcome: 'refunded', refund: 3000,
  tx: '0x' + sha256(Buffer.from('example refund transaction')), note: 'Sorry, refunded.' }, seller), 'Seller refunds 3,000 atoms on chain');
const noteClaim = sign('claim', { job, receipt, problem: 'incomplete', note: 'The answer stops mid-sentence.', refund: 0,
  issuedAt: T, expiresAt: T + 7 * 86400 }, buyer);
add(valid, 'claim-report-only', noteClaim, 'Report-only claim (refund 0) on the unpaid metered job', true);
const noteAnswer = sign('resolution', { claimId: hash(noteClaim), requestHash, outcome: 'none', refund: 0, tx: null,
  note: 'Thanks, raised maxOutputBytes.' }, seller);
add(valid, 'resolution-none', noteAnswer, 'Seller answers with no refund');
add(valid, 'report-unresolved-claim', sign('report', { subjectType: 'peer', subject: seller.id, reason: 'unresolved-claim', claim: noteClaim,
  offer: metered, resolution: noteAnswer, issuedAt: T, expiresAt: T + 7 * 86400 }, buyer),
  'Report of a claim the seller answered with no refund, with the offer and the answer as evidence', true);

// Invalid: each breaks exactly one rule.
const text = env => canonical(env);
add(invalid, 'bad-signature', { ...offer, signature: offer.signature.slice(0, -2) + (offer.signature.endsWith('AA') ? 'AQ' : 'AA') }, 'Signature does not verify');
add(invalid, 'body-tampered', { ...offer, body: { ...offer.body, terms: { ...offer.body.terms, price: 1 } } }, 'Body changed after signing');
add(invalid, 'non-canonical-whitespace', JSON.stringify(offer, null, 1), 'Same envelope with whitespace', true);
add(invalid, 'non-canonical-order', '{"version":1,' + text(offer).slice(1).replace(/,"version":1/, ''), 'Members not sorted', true);
add(invalid, 'wrong-version', { ...offer, version: 2 }, 'version 2');
add(invalid, 'unknown-kind', { ...offer, kind: 'quote' }, 'Kind not in version 1');
add(invalid, 'extra-member', { ...offer, extra: true }, 'Sixth envelope member');
add(invalid, 'short-key', { ...offer, publicKey: offer.publicKey.slice(0, -1) }, 'Public key not 32 bytes');
add(invalid, 'fraction', text(offer).replace('"price":3', '"price":3.5'), 'Non-integer number', true);

rmSync(new URL('valid/', dir), { recursive: true, force: true });
rmSync(new URL('invalid/', dir), { recursive: true, force: true });
const index = { now: NOW, keys: { seller: seller.id, buyer: buyer.id, reviewer: reviewer.id, curator: curator.id, relay: relay.id },
  // libp2p stream protocol names (spec/transport.md); `deprecated` names are still served until the noted version.
  protocols: { job: '/silkbroad/job/1.0.0', tunnel: '/silkbroad/tunnel/1.0.0', claim: '/silkbroad/claim/1.0.0', deprecated: { '/silkbroad/signed-inference/1.0.0': { use: '/silkbroad/job/1.0.0', until: 'v1.2' } } },
  valid: [], invalid: [] };
for (const [set, list] of [['valid', valid], ['invalid', invalid]]) {
  mkdirSync(new URL(set + '/', dir), { recursive: true });
  list.forEach(({ name, env, note, raw }, i) => {
    const file = `${set}/${String(i + 1).padStart(2, '0')}-${name}.json`;
    const bytes = typeof env === 'string' ? env : canonical(env);
    writeFileSync(new URL(file, dir), bytes);
    index[set].push({ file, ...(set === 'valid' ? { kind: env.kind, id: sha256(Buffer.from(bytes)), limit: raw ? 32768 : 8192 } : {}), note });
  });
}
writeFileSync(new URL('index.json', dir), JSON.stringify(index, null, 2) + '\n');
console.log(`wrote ${valid.length} valid and ${invalid.length} invalid vectors`);
