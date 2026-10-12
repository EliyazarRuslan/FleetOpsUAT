'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CaseValues } from '@/components/ui/case/caseEdit';
import type { AccidentRow, AccidentStats } from '@/components/accidents/types';
import type { AccidentAction, AccidentTabKey } from '@/lib/accidentCases';

export interface AccidentsResponse {
  success: boolean;
  data: AccidentRow[];
  stats: AccidentStats;
}

export interface AccidentListFilters {
  q: string;
  section: string;
  cce: string;
  claimType: string;
}

const NO_FILTERS: AccidentListFilters = { q: '', section: '', cce: '', claimType: '' };

async function readError(res: Response): Promise<Error> {
  const body: { error?: string } = await res.json().catch(() => ({}));
  return new Error(body.error ?? `HTTP ${res.status}`);
}

async function fetchAccidents(tab: AccidentTabKey, f: AccidentListFilters): Promise<AccidentsResponse> {
  const params = new URLSearchParams({ tab });
  if (f.q) params.set('q', f.q);
  if (f.section) params.set('section', f.section);
  if (f.cce) params.set('cce', f.cce);
  if (f.claimType) params.set('claimType', f.claimType);
  const res = await fetch(`/api/accidents?${params}`);
  if (!res.ok) throw await readError(res);
  const json: Partial<AccidentsResponse> & { error?: string } = await res.json().catch(() => ({}));
  if (!json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as AccidentsResponse;
}

const listKey = (tab: AccidentTabKey, f: AccidentListFilters) => ['accidents', tab, f.q, f.section, f.cce, f.claimType];

/** One register tab's rows and register-wide stats. */
export function useAccidentList(tab: AccidentTabKey, filters: AccidentListFilters) {
  return useQuery<AccidentsResponse>({ queryKey: listKey(tab, filters), queryFn: () => fetchAccidents(tab, filters) });
}

/**
 * Register total for a tab that is not on screen, so both tabs show a count.
 * Same key as that tab's unfiltered list, so switching to it is instant.
 */
export function useTabTotal(tab: AccidentTabKey): number | null {
  const { data } = useQuery<AccidentsResponse>({ queryKey: listKey(tab, NO_FILTERS), queryFn: () => fetchAccidents(tab, NO_FILTERS) });
  return data?.stats.total ?? null;
}

async function patchAccident(body: Record<string, string>): Promise<void> {
  const res = await fetch('/api/accidents', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await readError(res);
  const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
  if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
}

/** Writes that apply immediately: lifecycle actions and drawer saves. Both refresh every tab. */
export function useAccidentWrites() {
  const queryClient = useQueryClient();
  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: ['accidents'] }), [queryClient]);
  const runAction = useCallback(async (id: string, action: AccidentAction) => {
    await patchAccident({ id, action });
    await refresh();
  }, [refresh]);
  const patchCase = useCallback(async (id: string, changes: CaseValues) => {
    await patchAccident({ ...changes, id });
    await refresh();
  }, [refresh]);
  return { runAction, patchCase, patchRow: patchAccident };
}
