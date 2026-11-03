// QueryClient for the vendor portal (/v). Separate from the staff dashboard and
// /m clients: nothing is persisted, and auth failures route the vendor to the
// right screen globally (401 → sign in, 403 "Password change required" →
// change password). Queries/mutations opt out with `meta: { authRedirect: false }`.
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { BASE_QUERY_DEFAULTS } from '@/lib/query/baseQueryOptions';
import { VendorApiError, authRedirectFor } from '@/lib/vendorPortal/client';

export type AuthRedirect = (target: '/v/login' | '/v/password') => void;

const optedOut = (meta: Record<string, unknown> | undefined) => meta?.authRedirect === false;

/** Client errors (4xx) never succeed on retry; network/5xx get the base single retry. */
export function shouldRetryVendorQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof VendorApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < BASE_QUERY_DEFAULTS.retry;
}

export function createVendorQueryClient(onAuthRedirect: AuthRedirect): QueryClient {
  const handle = (error: unknown, meta: Record<string, unknown> | undefined) => {
    if (optedOut(meta)) return;
    const target = authRedirectFor(error);
    if (target) onAuthRedirect(target);
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => handle(error, query.meta) }),
    mutationCache: new MutationCache({
      onError: (error, _vars, _result, mutation) => handle(error, mutation.meta),
    }),
    defaultOptions: {
      queries: { ...BASE_QUERY_DEFAULTS, retry: shouldRetryVendorQuery },
      mutations: { retry: false },
    },
  });
}
