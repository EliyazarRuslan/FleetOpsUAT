/**
 * JWT secret resolution + production isolation check.
 *
 * Web (fleetops_token cookie, 8h) and mobile (bearer, 30d) tokens are both
 * HS256. If they share a secret, a 30-day mobile token pasted into the web
 * cookie verifies as a dashboard session. Dev may fall back to JWT_SECRET for
 * both; production must not — src/instrumentation.ts calls
 * assertJwtSecretIsolation() at server start and refuses to boot otherwise.
 */

const MIN_SECRET_LENGTH = 32;

type Env = Record<string, string | undefined>;

export function getWebJwtSecret(env: Env = process.env): Uint8Array {
  const raw = env.JWT_SECRET;
  if (!raw || raw.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be set and at least ${MIN_SECRET_LENGTH} characters`);
  }
  return new TextEncoder().encode(raw);
}

export function getMobileJwtSecret(env: Env = process.env): Uint8Array {
  const raw = env.MOBILE_JWT_SECRET || env.JWT_SECRET;
  if (!raw || raw.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `MOBILE_JWT_SECRET (or JWT_SECRET fallback) must be set and at least ${MIN_SECRET_LENGTH} characters`,
    );
  }
  return new TextEncoder().encode(raw);
}

/** Vendor portal cookie secret — no fallback: it must never equal a staff/mobile secret. */
export function getVendorJwtSecret(env: Env = process.env): Uint8Array {
  const raw = env.VENDOR_JWT_SECRET ?? '';
  if (raw.length < MIN_SECRET_LENGTH) {
    throw new Error(`VENDOR_JWT_SECRET must be set and at least ${MIN_SECRET_LENGTH} characters`);
  }
  return new TextEncoder().encode(raw);
}

/** Problems with the secret configuration; empty when production-safe. */
export function jwtSecretProblems(env: Env = process.env): string[] {
  const problems: string[] = [];
  const web = env.JWT_SECRET ?? '';
  const mobile = env.MOBILE_JWT_SECRET ?? '';
  if (web.length < MIN_SECRET_LENGTH) problems.push(`JWT_SECRET missing or shorter than ${MIN_SECRET_LENGTH} characters`);
  if (mobile.length < MIN_SECRET_LENGTH) problems.push(`MOBILE_JWT_SECRET missing or shorter than ${MIN_SECRET_LENGTH} characters`);
  if (web && mobile && web === mobile) problems.push('MOBILE_JWT_SECRET must differ from JWT_SECRET');
  if (env.VENDOR_PORTAL_ENABLED === '1') {
    const vendor = env.VENDOR_JWT_SECRET ?? '';
    if (vendor.length < MIN_SECRET_LENGTH) problems.push(`VENDOR_JWT_SECRET missing or shorter than ${MIN_SECRET_LENGTH} characters`);
    else if (vendor === web || vendor === mobile) problems.push('VENDOR_JWT_SECRET must differ from JWT_SECRET and MOBILE_JWT_SECRET');
  }
  return problems;
}

/** Throws in production when web and mobile tokens are not cryptographically isolated. */
export function assertJwtSecretIsolation(env: Env = process.env): void {
  if (env.NODE_ENV !== 'production') return;
  const problems = jwtSecretProblems(env);
  if (problems.length > 0) {
    throw new Error(`[jwt] refusing to start: ${problems.join('; ')}`);
  }
}
