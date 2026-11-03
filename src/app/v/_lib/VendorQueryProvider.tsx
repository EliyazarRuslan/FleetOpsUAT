'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { QueryClientProvider } from '@tanstack/react-query';
import { createVendorQueryClient } from './vendorQueryClient';

/** React Query provider for `/v/*` — its own client, never shared with staff or /m. */
export default function VendorQueryProvider({ children }: { children: React.ReactNode }) {
  // The App Router instance is stable for the life of the page, so the client
  // (created once) can hold it. Skip the redirect when already on the target.
  const router = useRouter();
  const [queryClient] = useState(() =>
    createVendorQueryClient((target) => {
      if (window.location.pathname !== target) router.replace(target);
    }),
  );
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
