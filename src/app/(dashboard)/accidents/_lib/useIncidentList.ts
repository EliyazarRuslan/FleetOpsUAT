'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import { usePageParam, useUrlState, useUrlString } from '@/hooks/useUrlState';
import { incidentApi, incidentKeys } from './incidentApi';
import { incidentSearchParams, type IncidentFilterValues } from './incidentFilters';

/** Incidents view state in the URL (?status ?severity ?claimStatus ?from ?to ?q ?page ?case) and its list query. */
export function useIncidentList() {
  const [status, setStatus] = useUrlString('status', { resetPage: true });
  const [severity, setSeverity] = useUrlString('severity', { resetPage: true });
  const [claimStatus, setClaimStatus] = useUrlString('claimStatus', { resetPage: true });
  const [from, setFrom] = useUrlString('from', { resetPage: true });
  const [to, setTo] = useUrlString('to', { resetPage: true });
  const [q, setQ] = useUrlString('q', { resetPage: true });
  const search = useSearchQuery({ initial: q, onCommit: (next) => setQ(next || null) });
  const [page, setPage] = usePageParam();
  const [openCase, setOpenCase] = useUrlString('case');
  const { setParams } = useUrlState();

  const filters: IncidentFilterValues = { status, severity, claimStatus, from, to, q: search.query };
  const params = incidentSearchParams(filters, page);
  const query = useQuery({
    queryKey: incidentKeys.list(params.toString()),
    queryFn: () => incidentApi.list(params),
    placeholderData: keepPreviousData,
  });

  const setters = { status: setStatus, severity: setSeverity, claimStatus: setClaimStatus, from: setFrom, to: setTo };
  // One URL write, so no filter survives a second replace racing the first.
  const clear = () => {
    search.clear();
    setParams({ status: null, severity: null, claimStatus: null, from: null, to: null, q: null, page: null });
  };
  const closeCase = () => setParams({ case: null, caseTab: null });
  return { filters, setters, search, page, setPage, query, openCase, setOpenCase, closeCase, clear };
}

export type IncidentListState = ReturnType<typeof useIncidentList>;
