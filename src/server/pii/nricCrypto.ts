// Field-level encryption for NRIC / FIN values (spec 2026-10-23 §3.6).
// AES-256-GCM, random 96-bit IV per value, authenticated with an AAD context
// (e.g. `accident-report:<id>`) so a ciphertext cannot be replayed into
// another record. Server-only; nothing here may be imported by client code.
//
// Keys: ACCIDENT_PII_KEY (base64, 32 bytes) + ACCIDENT_PII_KEY_ID (default
// 'k1') encrypt; ACCIDENT_PII_OLD_KEYS ("id:base64,id:base64") only decrypt,
// so rotation = move the current key to OLD_KEYS and set a new one.
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { accidentSasEnabled } from '@/lib/accidents/flag';

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER = 1 + IV_BYTES + TAG_BYTES;

export class PiiKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PiiKeyError';
  }
}

export interface SealedPii {
  keyId: string;
  /** version (1) | iv (12) | tag (16) | ciphertext */
  blob: Buffer;
}

function decodeKey(raw: string | undefined, label: string): Buffer {
  const text = (raw ?? '').trim();
  const key = /^[A-Za-z0-9+/]+={0,2}$/.test(text) ? Buffer.from(text, 'base64') : Buffer.alloc(0);
  if (key.length !== 32) throw new PiiKeyError(`${label} must be 32 bytes, base64 encoded`);
  return key;
}

function currentKey(): { keyId: string; key: Buffer } {
  const key = decodeKey(process.env.ACCIDENT_PII_KEY, 'ACCIDENT_PII_KEY');
  return { keyId: (process.env.ACCIDENT_PII_KEY_ID ?? '').trim() || 'k1', key };
}

function keyFor(keyId: string): Buffer {
  const current = currentKey();
  if (current.keyId === keyId) return current.key;
  for (const entry of (process.env.ACCIDENT_PII_OLD_KEYS ?? '').split(',')) {
    const [id, value] = entry.split(':');
    if (id?.trim() === keyId) return decodeKey(value, `ACCIDENT_PII_OLD_KEYS[${keyId}]`);
  }
  throw new PiiKeyError(`No PII key configured for key id "${keyId}"`);
}

/** Fail closed: with the accident flag on, a missing / malformed key stops the feature. */
export function assertPiiReady(): void {
  if (accidentSasEnabled()) currentKey();
}

export function encryptPii(clear: string, context: string): SealedPii {
  const { keyId, key } = currentKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const body = Buffer.concat([cipher.update(clear, 'utf8'), cipher.final()]);
  return { keyId, blob: Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]) };
}

/** Throws on a wrong key, wrong context or any tampered byte. */
export function decryptPii(sealed: SealedPii, context: string): string {
  const { blob } = sealed;
  if (blob.length <= HEADER || blob[0] !== VERSION) throw new Error('Malformed PII ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', keyFor(sealed.keyId), blob.subarray(1, 1 + IV_BYTES));
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(blob.subarray(1 + IV_BYTES, HEADER));
  return Buffer.concat([decipher.update(blob.subarray(HEADER)), decipher.final()]).toString('utf8');
}

/** String form for values nested in JSON: `<keyId>.<base64url blob>`. */
export function sealPiiToken(clear: string, context: string): string {
  const { keyId, blob } = encryptPii(clear, context);
  return `${keyId}.${blob.toString('base64url')}`;
}

export function openPiiToken(token: string, context: string): string {
  const dot = token.indexOf('.');
  if (dot <= 0) throw new Error('Malformed PII token');
  return decryptPii({ keyId: token.slice(0, dot), blob: Buffer.from(token.slice(dot + 1), 'base64url') }, context);
}
