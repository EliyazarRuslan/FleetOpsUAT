'use client';

import { useQuery } from '@tanstack/react-query';
import { VendorApiError, vendorApi } from '@/lib/vendorPortal/client';

export interface VendorMe {
  displayName: string;
  username: string;
  mustChangePassword: boolean;
  vendorName: string | null;
}

export type VendorSessionStatus = 'loading' | 'anonymous' | 'must-change' | 'ready';

export interface VendorSession {
  status: VendorSessionStatus;
  me: VendorMe | null;
  /** A non-auth failure (network / 5xx) — the session is unknown, not signed out. */
  error: VendorApiError | null;
}

export const vendorSessionKey = ['vendor', 'session'] as const;

const SESSION_STALE_MS = 60_000;

/** GET /api/vendor/auth/me, with 401 mapped to "nobody signed in" (null). */
export async function fetchVendorSession(signal?: AbortSignal): Promise<VendorMe | null> {
  try {
    return await vendorApi.get<VendorMe>('/api/vendor/auth/me', signal);
  } catch (err) {
    if (err instanceof VendorApiError && err.status === 401) return null;
    throw err;
  }
}

/** `undefined` = not known yet (first load, or a non-auth failure with no cached answer). */
export function sessionStatusOf(me: VendorMe | null | undefined): VendorSessionStatus {
  if (me === undefined) return 'loading';
  if (me === null) return 'anonymous';
  return me.mustChangePassword ? 'must-change' : 'ready';
}

export function useVendorSession(): VendorSession {
  const query = useQuery({
    queryKey: vendorSessionKey,
    queryFn: ({ signal }) => fetchVendorSession(signal),
    staleTime: SESSION_STALE_MS,
    // Pages decide what an anonymous visitor sees; never bounce globally from here.
    meta: { authRedirect: false },
  });
  const error = query.error instanceof VendorApiError ? query.error : null;
  return { status: sessionStatusOf(query.data), me: query.data ?? null, error };
}
