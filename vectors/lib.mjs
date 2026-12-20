// SPDX-License-Identifier: Apache-2.0
// A minimal, independent implementation of the encoding rules in spec/encoding.md (Node built-ins only).
import { createHash, createPrivateKey, createPublicKey, sign as edSign, verify as edVerify } from 'node:crypto';

export const DOMAIN = 'SilkBroad protocol envelope v1\n';
export const KINDS = ['listing', 'job', 'chunk', 'usage', 'pass', 'receipt', 'report', 'attestation', 'trust-list', 'claim', 'resolution'];
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');

export function canonical(x) {
  if (typeof x === 'string') {
    if (!x.isWellFormed()) throw new Error('lone surrogate');
    return JSON.stringify(x);
  }
  if (x === null || typeof x === 'boolean') return JSON.stringify(x);
  if (typeof x === 'number') {
    if (!Number.isSafeInteger(x) || Object.is(x, -0)) throw new Error('only safe integers');
    return String(x);
  }
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (typeof x !== 'object') throw new Error('not JSON data');
  return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}';
}
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const hash = value => sha256(Buffer.from(canonical(value)));

// Deterministic test keys: the 32-byte seed is SHA-256 of a label. Never use these for anything real.
export function testKey(label) {
  const seed = createHash('sha256').update('silkbroad test vector key: ' + label).digest();
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: 'der', type: 'pkcs8' });
  const id = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).subarray(SPKI.length).toString('base64url');
  return { privateKey, id };
}
const signingBytes = u => Buffer.concat([Buffer.from(DOMAIN), Buffer.from(canonical(u))]);
export function sign(kind, body, key) {
  const unsigned = { version: 1, kind, publicKey: key.id, body };
  return { ...unsigned, signature: edSign(null, signingBytes(unsigned), key.privateKey).toString('base64url') };
}

function b64url(x, length) {
  if (typeof x !== 'string' || !/^[A-Za-z0-9_-]+$/.test(x)) throw new Error('bad base64url');
  const b = Buffer.from(x, 'base64url');
  if (b.length !== length || b.toString('base64url') !== x) throw new Error('bad base64url length or form');
  return b;
}
// Parses raw bytes and checks the envelope rules of spec/encoding.md. Returns the envelope.
export function readEnvelope(bytes, { limit = 8192 } = {}) {
  if (bytes.length > limit) throw new Error('message too large');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const env = JSON.parse(text);
  if (canonical(env) !== text) throw new Error('non-canonical JSON');
  if (!env || typeof env !== 'object' || Object.keys(env).sort().join() !== 'body,kind,publicKey,signature,version') throw new Error('envelope members');
  if (env.version !== 1 || !KINDS.includes(env.kind)) throw new Error('version or kind');
  const pub = createPublicKey({ key: Buffer.concat([SPKI, b64url(env.publicKey, 32)]), format: 'der', type: 'spki' });
  const { version, kind, publicKey, body } = env;
  if (!edVerify(null, signingBytes({ version, kind, publicKey, body }), pub, b64url(env.signature, 64))) throw new Error('invalid signature');
  return env;
}

// libp2p peer ID of an Ed25519 key (spec/listings.md#libp2p-routes): base58btc(identity multihash of the protobuf key).
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function peerID(id) {
  const bytes = Buffer.concat([Buffer.from('002408011220', 'hex'), Buffer.from(id, 'base64url')]);
  let n = BigInt('0x' + bytes.toString('hex')), out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = '1' + out; }
  return out;
}
