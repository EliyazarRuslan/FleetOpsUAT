'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fmtCount } from '@/lib/format/number';
import type { Customer, CustomersMeta } from './types';

interface CustomersResponse {
  success: boolean;
  data: Customer[];
  meta: CustomersMeta;
}

/** Rows per page — the API pages server-side and accepts 10–200. */
export const PAGE_SIZE = 50;
const EMPTY_META: CustomersMeta = { total: 0, page: 1, limit: PAGE_SIZE, totalPages: 0 };

function countLabel(total: number, search: string): string {
  const count = fmtCount(total, 'customer');
  return search ? `${count} match` : count;
}

export type CustomersResult = ReturnType<typeof useCustomers>;

/** One server page of the customer directory plus the toolbar count label. */
export function useCustomers(search: string, page: number) {
  const query = useQuery<CustomersResponse>({
    queryKey: ['customers', search, page, PAGE_SIZE],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (search) params.set('q', search);
      const res = await fetch(`/api/customers?${params}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    // Keep the last page on screen while the next search / page loads.
    placeholderData: keepPreviousData,
  });
  const { data, isLoading, isError, refetch } = query;
  const meta = data?.meta ?? EMPTY_META;
  // While loading with no prior data the count is unknown — show an em-dash,
  // not a hardcoded 0. Once data settles the real total (maybe 0) shows.
  const initialLoad = isLoading && !data;
  return {
    customers: data?.data ?? [],
    pageCount: meta.totalPages,
    total: meta.total,
    pageSize: meta.limit,
    /** Rows in the (unfiltered) export; unknown while a search narrows the list. */
    allCount: search ? undefined : meta.total,
    initialLoad,
    isError,
    refetch,
    totalLabel: initialLoad ? '—' : countLabel(meta.total, search),
  };
}
