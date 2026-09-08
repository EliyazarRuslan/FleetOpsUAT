/**
 * Next.js instrumentation hook — runs once when a server instance starts.
 *
 * Fails fast in production when web and mobile JWT secrets are missing or
 * identical: a service that refuses to start beats one that silently accepts
 * 30-day mobile tokens as dashboard sessions. No-op in dev/test.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { assertJwtSecretIsolation } = await import('@/lib/jwt-secrets');
  assertJwtSecretIsolation();
}
