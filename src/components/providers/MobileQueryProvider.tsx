'use client';

import { useState } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { idbStorage } from '@/lib/offline/idbStorage';
import {
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE_MS,
  createMobileQueryClient,
} from '@/lib/offline/queryPersistence';

/**
 * React Query provider for `/m/*` with the cache persisted to IndexedDB.
 *
 * On a cold start (Android killed the tab, or the phone is offline) the
 * last successful responses — job lists, recovery pool, job cards, fleet
 * list — are restored before the first render's queries fire, so screens
 * render from the last sync instead of an empty state.
 *
 * Only successful queries are persisted (TanStack default). The dashboard
 * keeps using the plain `QueryProvider`; nothing here touches it.
 */
export default function MobileQueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createMobileQueryClient);
  const [persister] = useState(() =>
    createAsyncStoragePersister({
      storage: idbStorage,
      key: QUERY_CACHE_KEY,
      // Coalesce the burst of cache updates after a refetch into one IDB write.
      throttleTime: 1000,
    }),
  );

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: QUERY_CACHE_MAX_AGE_MS,
        buster: QUERY_CACHE_BUSTER,
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
