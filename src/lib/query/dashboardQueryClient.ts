import { QueryClient } from '@tanstack/react-query';
import { BASE_QUERY_DEFAULTS } from './baseQueryOptions';

/** Dashboard `QueryClient` — the shared base defaults, unmodified. */
export function createDashboardQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { ...BASE_QUERY_DEFAULTS },
    },
  });
}
