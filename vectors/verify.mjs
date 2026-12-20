// SPDX-License-Identifier: Apache-2.0
// Checks every vector against the envelope rules (spec/encoding.md) and the stream bindings of spec/jobs.md
// and spec/billing.md, using vectors/lib.mjs only. Run: node vectors/verify.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { checkTranscript } from './connector.mjs';
import { hash, peerID, readEnvelope, sha256 } from './lib.mjs';

const dir = new URL('./', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
let failed = 0;
const ok = (cond, msg) => { if (!cond) { failed++; console.error('FAIL ' + msg); } };
const byName = {};
for (const v of index.valid) {
  const bytes = readFileSync(new URL(v.file, dir));
  try {
    const env = readEnvelope(bytes, { limit: v.limit });
    ok(env.kind === v.kind, `${v.file}: kind`);
    ok(sha256(bytes) === v.id && hash(env) === v.id, `${v.file}: envelope ID`);
    const b = env.body;
    if ('issuedAt' in b) ok(b.issuedAt <= index.now + 5 && b.expiresAt > index.now && b.expiresAt > b.issuedAt, `${v.file}: lifetime`);
    byName[v.file.replace(/^valid\/\d+-|\.json$/g, '')] = env;
    console.log('ok   ' + v.file);
  } catch (e) { failed++; console.error(`FAIL ${v.file}: ${e.message}`); }
}
for (const v of index.invalid) {
  let rejected = false;
  try { readEnvelope(readFileSync(new URL(v.file, dir))); } catch { rejected = true; }
  ok(rejected, `${v.file} was accepted`);
  if (rejected) console.log('ok   ' + v.file + ' (rejected)');
}
// Bindings across vectors: offer -> job -> chunks -> receipt -> attestation.
const { 'listing-offer-metered': offer, 'job-inline': job, 'receipt-metered': receipt, attestation } = byName;
const chunks = Object.keys(byName).filter(n => n.startsWith('chunk-')).sort().map(n => byName[n]);
ok(job.body.offerId === hash(offer) && job.body.seller === offer.publicKey, 'job binds the offer');
const output = chunks.map(c => c.body.text).join('');
ok(chunks.every((c, i) => c.body.seq === i && c.body.requestHash === hash(job) && c.publicKey === offer.publicKey), 'chunks bind the job');
ok(receipt.body.seq === chunks.length && receipt.body.outputHash === sha256(Buffer.from(output)), 'receipt binds the output');
ok(receipt.body.usage.per === offer.body.terms.per &&
  receipt.body.simulatedCharged === offer.body.terms.price * receipt.body.usage.quantity &&
  receipt.body.simulatedCharged <= job.body.maxCredits, 'receipt charge = price x quantity within the cap');
ok(attestation.body.receiptId === hash(receipt) && attestation.publicKey !== receipt.publicKey, 'attestation binds the receipt');
const detached = byName['job-detached'];
ok(detached.body.inputHash === hash({ prompt: 'x'.repeat(5000) }), 'detached input hash');
const routed = byName['listing-offer-routes'];
ok(routed.body.details.routes.length <= 4 && routed.body.details.routes.every(r => Buffer.byteLength(r) <= 256 &&
  r.endsWith('/p2p/' + peerID(routed.publicKey))), 'routes end in the signer\'s peer ID');
ok(peerID(routed.publicKey).startsWith('12D3KooW'), 'peer ID form');
const capacity = byName['listing-offer-capacity'].body.details.capacity;
ok(Object.keys(capacity).every(k => k === 'concurrent' || k === 'available') && Object.keys(capacity).length >= 1 &&
  Number.isSafeInteger(capacity.concurrent) && capacity.concurrent >= 1 && capacity.concurrent <= 1024 &&
  Number.isSafeInteger(capacity.available) && capacity.available >= 0 && capacity.available <= 1e15, 'capacity shape');
// Claims (spec/claims.md): claim -> job + receipt, resolution -> claim, report -> claim + offer + resolution.
for (const [c, r] of [['claim-wrong-output', 'resolution-refunded'], ['claim-report-only', 'resolution-none']]) {
  const claim = byName[c].body, res = byName[r];
  const atoms = claim.job.body.offerId === hash(byName['listing-offer-claims']) ? byName['listing-offer-claims'].body.details.payment.atomsPerCredit : 0;
  ok(byName[c].publicKey === claim.job.publicKey, `${c}: signed by the job's buyer`);
  ok(claim.receipt.publicKey === claim.job.body.seller && claim.receipt.body.requestHash === hash(claim.job), `${c}: receipt binds the job`);
  ok(Number.isSafeInteger(claim.refund) && claim.refund >= 0 && claim.refund <= claim.job.body.maxCredits * atoms, `${c}: refund within the cap`);
  ok(Buffer.byteLength(claim.note) <= 512 && ['not-delivered', 'wrong-output', 'incomplete', 'overcharged', 'other'].includes(claim.problem), `${c}: problem and note`);
  ok(res.publicKey === claim.job.body.seller && res.body.claimId === hash(byName[c]) && res.body.requestHash === hash(claim.job), `${r}: binds the claim`);
  ok(res.body.outcome === 'refunded' ? /^0x[0-9a-f]{64}$/.test(res.body.tx) && res.body.refund > 0 : res.body.tx === null, `${r}: outcome and tx`);
}
const unresolved = byName['report-unresolved-claim'];
ok(unresolved.publicKey === unresolved.body.claim.publicKey && unresolved.body.subject === unresolved.body.claim.body.job.body.seller &&
  unresolved.body.claim.body.job.body.offerId === hash(unresolved.body.offer) && unresolved.body.resolution.body.claimId === hash(unresolved.body.claim) &&
  !['refunded', 'credited'].includes(unresolved.body.resolution.body.outcome), 'unresolved-claim report binds claim, offer and resolution');
ok(index.protocols.claim === '/silkbroad/claim/1.0.0', 'claim stream name');
const transport = readFileSync(new URL('../spec/transport.md', dir), 'utf8');
const names = [index.protocols.job, index.protocols.tunnel, index.protocols.claim, ...Object.keys(index.protocols.deprecated)];
ok(names.every(n => /^\/silkbroad\/[a-z0-9-]+\/\d+\.\d+\.\d+$/.test(n) && transport.includes('`' + n + '`')), 'stream names are in spec/transport.md');
ok(Object.values(index.protocols.deprecated).every(d => d.use === index.protocols.job), 'deprecated job stream points at the job stream');
// Connector transcripts (spec/connectors.md).
for (const set of ['valid', 'invalid']) {
  for (const f of readdirSync(new URL(`connector/${set}/`, dir)).sort()) {
    let error = null;
    try { checkTranscript(readFileSync(new URL(`connector/${set}/${f}`, dir), 'utf8')); } catch (e) { error = e; }
    ok(set === 'valid' ? !error : !!error, `connector/${set}/${f}: ${error ? error.message : 'was accepted'}`);
    if (set === 'valid' ? !error : !!error) console.log(`ok   connector/${set}/${f}${error ? ' (rejected: ' + error.message + ')' : ''}`);
  }
}
console.log(failed ? `${failed} failure(s)` : 'all vectors pass');
process.exit(failed ? 1 : 0);
