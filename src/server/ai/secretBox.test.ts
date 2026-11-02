import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SecretsKeyError,
  currentKid,
  hasSecretsKey,
  keyHint,
  loadMasterKeys,
  openSecret,
  providerKeyAad,
  sealSecret,
  sealedKid,
} from './secretBox';

const KEY_A = randomBytes(32).toString('base64');
const KEY_B = randomBytes(32).toString('base64');
const ID = '3f2b8c1e-0d4a-4c8e-9a1b-2c3d4e5f6a7b';
const ENDPOINT = 'https://api.openai.com/v1';
const AAD = providerKeyAad(ID, ENDPOINT);
const PLAIN = 'sk-synthetic-test-key-0000000000001234';

function tamperPart(sealed: string, index: number): string {
  const parts = sealed.split(':');
  const buf = Buffer.from(parts[index], 'base64');
  buf[0] ^= 0x01;
  parts[index] = buf.toString('base64');
  return parts.join(':');
}

describe('secretBox', () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', KEY_A);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY_PREVIOUS', '');
    vi.stubEnv('JWT_SECRET', 'jwt-secret-for-tests');
    vi.stubEnv('MOBILE_JWT_SECRET', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    errSpy.mockRestore();
  });

  it('round-trips a key and embeds the current kid', () => {
    const { sealed, kid } = sealSecret(PLAIN, AAD);
    expect(sealed.startsWith(`v1:${kid}:`)).toBe(true);
    expect(sealed).not.toContain(PLAIN);
    expect(kid).toBe(currentKid());
    expect(sealedKid(sealed)).toBe(kid);
    expect(openSecret(sealed, AAD)).toBe(PLAIN);
  });

  it('uses a fresh IV for every seal', () => {
    expect(sealSecret(PLAIN, AAD).sealed).not.toBe(sealSecret(PLAIN, AAD).sealed);
  });

  it('rejects a different provider id in the AAD', () => {
    const { sealed } = sealSecret(PLAIN, AAD);
    const otherId = providerKeyAad('11111111-2222-4333-8444-555555555555', ENDPOINT);
    expect(() => openSecret(sealed, otherId)).toThrow(SecretsKeyError);
  });

  it('rejects a different endpoint in the AAD (DB endpoint edit)', () => {
    const { sealed } = sealSecret(PLAIN, AAD);
    expect(() => openSecret(sealed, providerKeyAad(ID, 'https://evil.example.com/v1'))).toThrow(SecretsKeyError);
  });

  it('detects tampering of the ciphertext and of the tag', () => {
    const { sealed } = sealSecret(PLAIN, AAD);
    expect(() => openSecret(tamperPart(sealed, 4), AAD)).toThrow(SecretsKeyError);
    expect(() => openSecret(tamperPart(sealed, 3), AAD)).toThrow(SecretsKeyError);
    expect(() => openSecret(tamperPart(sealed, 2), AAD)).toThrow(SecretsKeyError);
  });

  it('rejects a short tag or IV and unknown formats', () => {
    const parts = sealSecret(PLAIN, AAD).sealed.split(':');
    const shortTag = [...parts.slice(0, 3), Buffer.from(parts[3], 'base64').subarray(0, 12).toString('base64'), parts[4]];
    const shortIv = [parts[0], parts[1], Buffer.from(parts[2], 'base64').subarray(0, 8).toString('base64'), parts[3], parts[4]];
    expect(() => openSecret(shortTag.join(':'), AAD)).toThrow(/Unknown secret format/);
    expect(() => openSecret(shortIv.join(':'), AAD)).toThrow(/Unknown secret format/);
    expect(() => openSecret('v2:abc:def', AAD)).toThrow(SecretsKeyError);
  });

  it('throws SecretsKeyError without leaking key material when the key is missing', () => {
    const { sealed } = sealSecret(PLAIN, AAD);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', '');
    expect(hasSecretsKey()).toBe(false);
    expect(() => sealSecret(PLAIN, AAD)).toThrow(SecretsKeyError);
    try {
      openSecret(sealed, AAD);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SecretsKeyError);
      const msg = (err as Error).message;
      expect(msg).not.toContain(KEY_A);
      expect(msg).not.toContain(PLAIN);
      expect(msg).toMatch(/FLEETOPS_AI_SECRETS_KEY/);
    }
  });

  it('fails to open with the wrong master key', () => {
    const { sealed } = sealSecret(PLAIN, AAD);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', KEY_B);
    expect(() => openSecret(sealed, AAD)).toThrow(SecretsKeyError);
  });

  it('treats a key that is not 32 bytes as absent and logs once without the value', () => {
    const shortKey = randomBytes(16).toString('base64');
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', shortKey);
    expect(loadMasterKeys().current).toBeNull();
    expect(hasSecretsKey()).toBe(false);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', 'not base64 at all!!');
    expect(hasSecretsKey()).toBe(false);
    const logged = errSpy.mock.calls.flat().join(' ');
    expect(logged).toContain('expected base64 of 32 bytes');
    expect(logged).not.toContain(shortKey);
  });

  it('rejects a master key equal to JWT_SECRET', () => {
    vi.stubEnv('JWT_SECRET', KEY_A);
    expect(hasSecretsKey()).toBe(false);
    vi.stubEnv('JWT_SECRET', 'other');
    vi.stubEnv('MOBILE_JWT_SECRET', KEY_A);
    expect(hasSecretsKey()).toBe(false);
  });

  it('opens values sealed with the previous key during rotation', () => {
    const { sealed, kid: oldKid } = sealSecret(PLAIN, AAD);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', KEY_B);
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY_PREVIOUS', KEY_A);
    expect(currentKid()).not.toBe(oldKid);
    expect(openSecret(sealed, AAD)).toBe(PLAIN);
    const resealed = sealSecret(PLAIN, AAD);
    expect(resealed.kid).toBe(currentKid());
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY_PREVIOUS', '');
    expect(openSecret(resealed.sealed, AAD)).toBe(PLAIN);
    expect(() => openSecret(sealed, AAD)).toThrow(SecretsKeyError);
  });

  it('keyHint shows the last four only for long keys', () => {
    expect(keyHint('abcdefghijkl1234')).toBe('…1234');
    expect(keyHint('short-key')).toBe('••••');
  });

  it('binds lower-cased id and endpoint into the AAD', () => {
    expect(providerKeyAad(ID.toUpperCase(), ENDPOINT)).toBe(`fc_ai_providers:v1:${ID}:${ENDPOINT}`);
  });
});
