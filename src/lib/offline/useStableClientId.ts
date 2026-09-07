'use client';

/**
 * React wrapper around {@link getStableClientId} (see `clientId.ts` for the
 * full rationale). Split into its own file so `clientId.ts` itself stays
 * React-free and importable from `queue.ts` (no React dependency there).
 */

import { useState } from 'react';
import { getStableClientId } from './clientId';

/**
 * Stable for the component's lifetime AND across remounts — pass `ttlMs` to
 * override the default TTL (e.g. `CLAIM_CLIENT_ID_TTL_MS` for the claim form).
 */
export function useStableClientId(scope: string, ttlMs?: number): string {
  const [id] = useState(() => getStableClientId(scope, ttlMs));
  return id;
}
