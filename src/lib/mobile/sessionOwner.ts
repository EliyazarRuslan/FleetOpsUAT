/** Client-side partition key only. Servers still verify the JWT and authorize every request. */
export function ownerFromToken(token: string | null): string | null {
  if (!token) return null;
  try {
    const [, encoded] = token.split('.');
    if (!encoded) return null;
    const payload = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown; type?: unknown };
    return payload.type === 'mobile' && typeof payload.sub === 'string' && payload.sub.length > 0
      ? payload.sub : null;
  } catch {
    return null;
  }
}

export function currentOwnerId(): string | null {
  try {
    return typeof window === 'undefined' ? null : ownerFromToken(window.localStorage.getItem('fleetops_mobile_token'));
  } catch {
    return null;
  }
}

/**
 * Namespace device-only keys; never changes server idempotency IDs in request bodies.
 * Owner-scoped data deliberately survives logout (see auth.tsx `logout`): unsent
 * signature PNGs and condition drafts stay for their owner, and nobody else's
 * session reads them, because every read goes through this key / the queue's `ownerId`.
 */
export function ownerScopedKey(key: string): string {
  const ownerId = currentOwnerId();
  return `${ownerId ? encodeURIComponent(ownerId) : 'unowned'}:${key}`;
}
