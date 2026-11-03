'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Quotation } from './types';

export const QUOTATIONS_PAGE_SIZE = 50;
const POLL_MS = 15_000;
const SLOW_MS = 12_000;

export interface QuotationsPage {
  quotations: Quotation[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

async function fetchPage(status: string, page: number, signal: AbortSignal): Promise<QuotationsPage> {
  const params = new URLSearchParams({ page: String(page), limit: String(QUOTATIONS_PAGE_SIZE) });
  if (status) params.set('status', status);
  const res = await fetch(`/api/quotations?${params}`, { signal });
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(failed.error || `HTTP ${res.status}`);
  }
  const data = (await res.json()) as Partial<QuotationsPage>;
  return {
    quotations: data.quotations ?? [],
    pagination: data.pagination ?? { page, limit: QUOTATIONS_PAGE_SIZE, total: 0, pages: 0 },
  };
}

/** The requested page, or the last page when the list shrank under it (e.g. after a decision). */
async function fetchQuotations(status: string, page: number, signal: AbortSignal): Promise<QuotationsPage> {
  const first = await fetchPage(status, page, signal);
  const last = first.pagination.pages;
  return last > 0 && page > last ? fetchPage(status, last, signal) : first;
}

/** True once `active` has stayed on for SLOW_MS (a "Still loading…" hint). No state is set in the effect body. */
function useSlowFlag(active: boolean, key: string): boolean {
  const [slowKey, setSlowKey] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(() => setSlowKey(key), SLOW_MS);
    return () => window.clearTimeout(t);
  }, [active, key]);
  return active && slowKey === key;
}

/** One page of quotations for a status, refreshed every 15 s while the page is open. */
export function useQuotationsList(status: string, page: number) {
  const query = useQuery<QuotationsPage>({
    queryKey: ['quotations', status, page],
    queryFn: ({ signal }) => fetchQuotations(status, page, signal),
    refetchInterval: POLL_MS,
    placeholderData: (prev) => prev,
    retry: 1,
  });
  const slowLoad = useSlowFlag(query.isPending, `${status}|${page}`);
  return { query, slowLoad };
}
