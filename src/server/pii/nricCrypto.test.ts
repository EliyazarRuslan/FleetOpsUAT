import { randomBytes } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PiiKeyError,
  assertPiiReady,
  decryptPii,
  encryptPii,
  openPiiToken,
  sealPiiToken,
} from './nricCrypto';

const KEY = randomBytes(32).toString('base64');

beforeEach(() => {
  vi.stubEnv('ACCIDENT_PII_KEY', KEY);
  vi.stubEnv('ACCIDENT_PII_KEY_ID', 'k2');
  vi.stubEnv('ACCIDENT_PII_OLD_KEYS', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('encryptPii / decryptPii', () => {
  it('round-trips and records the key id', () => {
    const sealed = encryptPii('S1234567D', 'report:r1');
    expect(sealed.keyId).toBe('k2');
    expect(sealed.blob.includes(Buffer.from('S1234567D'))).toBe(false);
    expect(decryptPii(sealed, 'report:r1')).toBe('S1234567D');
  });

  it('uses a fresh IV per value', () => {
    const a = encryptPii('S1234567D', 'ctx');
    const b = encryptPii('S1234567D', 'ctx');
    expect(a.blob.equals(b.blob)).toBe(false);
  });

  it('detects a tampered ciphertext, tag or IV', () => {
    const sealed = encryptPii('S1234567D', 'ctx');
    for (const at of [1, 13, sealed.blob.length - 1]) {
      const blob = Buffer.from(sealed.blob);
      blob[at] ^= 0x01;
      expect(() => decryptPii({ keyId: 'k2', blob }, 'ctx')).toThrow();
    }
  });

  it('is bound to its context (a value cannot be moved to another report)', () => {
    const sealed = encryptPii('S1234567D', 'report:r1');
    expect(() => decryptPii(sealed, 'report:r2')).toThrow();
  });

  it('decrypts values sealed under a rotated-out key', () => {
    const sealed = encryptPii('T1234567J', 'ctx');
    vi.stubEnv('ACCIDENT_PII_KEY', randomBytes(32).toString('base64'));
    vi.stubEnv('ACCIDENT_PII_KEY_ID', 'k3');
    vi.stubEnv('ACCIDENT_PII_OLD_KEYS', `k2:${KEY}`);
    expect(decryptPii(sealed, 'ctx')).toBe('T1234567J');
    expect(encryptPii('x', 'ctx').keyId).toBe('k3');
  });

  it('fails closed for an unknown key id', () => {
    const sealed = encryptPii('S1234567D', 'ctx');
    expect(() => decryptPii({ ...sealed, keyId: 'nope' }, 'ctx')).toThrow(PiiKeyError);
  });
});

describe('missing / bad key', () => {
  it.each(['', 'not-base64!', Buffer.alloc(16).toString('base64')])('refuses to encrypt with key %j', (k) => {
    vi.stubEnv('ACCIDENT_PII_KEY', k);
    expect(() => encryptPii('S1234567D', 'ctx')).toThrow(PiiKeyError);
  });

  it('assertPiiReady fails closed only when the flag is on', () => {
    vi.stubEnv('ACCIDENT_PII_KEY', '');
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'false');
    expect(() => assertPiiReady()).not.toThrow();
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    expect(() => assertPiiReady()).toThrow(PiiKeyError);
    vi.stubEnv('ACCIDENT_PII_KEY', KEY);
    expect(() => assertPiiReady()).not.toThrow();
  });
});

describe('string tokens (NRICs inside form JSON)', () => {
  it('round-trips and is tamper evident', () => {
    const token = sealPiiToken('G1234567X', 'report:r1');
    expect(token).toMatch(/^k2\.[A-Za-z0-9_-]+$/);
    expect(token).not.toContain('G1234567X');
    expect(openPiiToken(token, 'report:r1')).toBe('G1234567X');
    const flipped = token.slice(0, -2) + (token.endsWith('A') ? 'BB' : 'AA');
    expect(() => openPiiToken(flipped, 'report:r1')).toThrow();
    expect(() => openPiiToken('garbage', 'report:r1')).toThrow();
  });
});
