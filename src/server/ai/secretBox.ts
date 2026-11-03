/**
 * AES-256-GCM sealing for AI provider API keys stored in fc_ai_providers.
 *
 * Master key: FLEETOPS_AI_SECRETS_KEY = base64 of exactly 32 random bytes
 * (no passphrase KDF). FLEETOPS_AI_SECRETS_KEY_PREVIOUS keeps rows sealed
 * with a retired key openable until scripts/rotate-ai-provider-keys.ts
 * re-seals them.
 *
 * Sealed form: `v1:<kid>:<iv b64>:<tag b64>:<ct b64>` with a 12-byte IV and a
 * 16-byte tag. `kid` names the master key that sealed the value (a non-secret
 * hash prefix). The AAD binds the row id and its endpoint, so a value cannot
 * be moved to another row and a DB edit of the endpoint makes the key
 * unopenable.
 *
 * Keys are read lazily per call with a dynamic `process.env[name]` lookup so
 * Next cannot inline a stale build-time value (see chatLlm.ts). No message
 * produced here ever contains key material.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export class SecretsKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretsKeyError';
  }
}

export const SECRETS_KEY_ENV = 'FLEETOPS_AI_SECRETS_KEY';
export const SECRETS_KEY_PREVIOUS_ENV = 'FLEETOPS_AI_SECRETS_KEY_PREVIOUS';

const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const JWT_ENVS = ['JWT_SECRET', 'MOBILE_JWT_SECRET'] as const;

export interface MasterKey {
  kid: string;
  key: Buffer;
}

const warned = new Set<string>();
function warnOnce(name: string, reason: string): void {
  const tag = `${name}:${reason}`;
  if (warned.has(tag)) return;
  warned.add(tag);
  // Names the variable and the rule only — never the value.
  console.error(`[ai-secrets] ${name} invalid: ${reason}`);
}

function kidFor(key: Buffer): string {
  return createHash('sha256').update('fleetops-ai-kid:').update(key).digest('hex').slice(0, 8);
}

function parseKey(name: string, env: NodeJS.ProcessEnv): MasterKey | null {
  const raw = (env[name] ?? '').trim();
  if (!raw) return null;
  const key = BASE64_RE.test(raw) ? Buffer.from(raw, 'base64') : Buffer.alloc(0);
  if (key.length !== KEY_BYTES) {
    warnOnce(name, 'expected base64 of 32 bytes');
    return null;
  }
  for (const jwtName of JWT_ENVS) {
    const jwt = (env[jwtName] ?? '').trim();
    if (jwt && jwt === raw) {
      warnOnce(name, `must differ from ${jwtName}`);
      return null;
    }
  }
  return { kid: kidFor(key), key };
}

export function loadMasterKeys(env: NodeJS.ProcessEnv = process.env): {
  current: MasterKey | null;
  previous: MasterKey | null;
} {
  const current = parseKey(SECRETS_KEY_ENV, env);
  const previousRaw = parseKey(SECRETS_KEY_PREVIOUS_ENV, env);
  const previous = previousRaw && previousRaw.kid !== current?.kid ? previousRaw : null;
  return { current, previous };
}

export function hasSecretsKey(): boolean {
  return loadMasterKeys().current !== null;
}

export function currentKid(): string | null {
  return loadMasterKeys().current?.kid ?? null;
}

export function sealSecret(plain: string, aad: string): { sealed: string; kid: string } {
  const { current } = loadMasterKeys();
  if (!current) throw new SecretsKeyError(`${SECRETS_KEY_ENV} is not configured.`);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', current.key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const sealed = [
    VERSION,
    current.kid,
    iv.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    ct.toString('base64'),
  ].join(':');
  return { sealed, kid: current.kid };
}

export const UNDECRYPTABLE_MESSAGE =
  `saved key cannot be decrypted (${SECRETS_KEY_ENV} missing or rotated without the previous key); re-enter the key`;

/** Opens a sealed value. Throws SecretsKeyError on a missing key, an unknown kid or a bad tag. */
export function openSecret(sealed: string, aad: string): string {
  const parts = sealed.split(':');
  if (parts.length !== 5 || parts[0] !== VERSION) throw new SecretsKeyError('Unknown secret format.');
  const [, kid, ivB64, tagB64, ctB64] = parts;
  const { current, previous } = loadMasterKeys();
  const master = [current, previous].find((k) => k?.kid === kid) ?? null;
  if (!master) throw new SecretsKeyError(UNDECRYPTABLE_MESSAGE);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  // GCM accepts a shortened tag, which weakens the integrity check.
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new SecretsKeyError('Unknown secret format.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', master.key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new SecretsKeyError(UNDECRYPTABLE_MESSAGE);
  }
}

/** The kid embedded in a sealed value, or null if the format is unknown. */
export function sealedKid(sealed: string): string | null {
  const parts = sealed.split(':');
  return parts.length === 5 && parts[0] === VERSION ? parts[1] : null;
}

/** What the admin page shows of a key: `…last4` for long keys, else a mask. */
export function keyHint(plain: string): string {
  return plain.length >= 12 ? `…${plain.slice(-4)}` : '••••';
}

export function providerKeyAad(id: string, endpoint: string): string {
  return `fc_ai_providers:v1:${id.toLowerCase()}:${endpoint}`;
}
