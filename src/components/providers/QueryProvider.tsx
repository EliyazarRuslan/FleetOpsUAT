'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createDashboardQueryClient } from '@/lib/query/dashboardQueryClient';

export default function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createDashboardQueryClient);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
