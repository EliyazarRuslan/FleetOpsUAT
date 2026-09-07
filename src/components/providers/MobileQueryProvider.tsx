'use client';

import { useState } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { useIsRestoring } from '@tanstack/react-query';
import { idbStorage } from '@/lib/offline/idbStorage';
import {
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE_MS,
  createMobileQueryClient,
  mobileDehydrateOptions,
} from '@/lib/offline/queryPersistence';
import Spinner from '@/components/ui/spinner';

/** Hold the tree until the persisted cache is hydrated, so lists never flash empty. */
function RestoreGate({ children }: { children: React.ReactNode }) {
  const isRestoring = useIsRestoring();
  if (isRestoring) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--color-cream)]">
        <Spinner size="lg" />
      </div>
    );
  }
  return <>{children}</>;
}

/**
 * React Query provider for `/m/*` with the cache persisted to IndexedDB.
 *
 * On a cold start (Android killed the tab, or the phone is offline) the
 * last successful responses — job lists, recovery pool, job cards, fleet
 * list — are restored before the first render's queries fire, so screens
 * render from the last sync instead of an empty state. `RestoreGate` holds
 * the whole tree behind a spinner while that restore is in flight: while
 * restoring, every query reports `status: 'pending'` / `fetchStatus: 'idle'`
 * (so `isLoading` is false and `data` is undefined), which would otherwise
 * flash each list's empty state for the duration of the IndexedDB read.
 *
 * Only successful queries on the `PERSISTED_QUERY_KEY_PREFIXES` allowlist
 * are written to disk (see `queryPersistence.ts`) — customer PII lookups and
 * the runner's earnings statement are deliberately excluded. The dashboard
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
        dehydrateOptions: mobileDehydrateOptions,
      }}
      onError={() => {
        console.error('[query cache] restore failed — starting with an empty cache');
      }}
    >
      <RestoreGate>{children}</RestoreGate>
    </PersistQueryClientProvider>
  );
}
