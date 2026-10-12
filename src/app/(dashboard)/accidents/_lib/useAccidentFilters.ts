'use client';

import { useState } from 'react';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import type { AccidentKpi } from '@/components/accidents/accidentKpi';

/**
 * Search + filter state for one accident register. Every change sends the
 * list back to page 1 (`resetPage`); `reset` clears everything without
 * touching the URL (the tab switch already replaces it).
 */
export function useAccidentFilters(resetPage: () => void) {
  const search = useSearchQuery({ delay: 350 });
  const [section, setSectionState] = useState('');
  const [cce, setCceState] = useState('');
  const [claimType, setClaimTypeState] = useState('');
  const [kpi, setKpiState] = useState<AccidentKpi | ''>('');

  const reset = () => {
    search.clear();
    setSectionState('');
    setCceState('');
    setClaimTypeState('');
    setKpiState('');
  };
  const changed = <T,>(set: (value: T) => void) => (value: T) => { set(value); resetPage(); };

  return {
    input: search.input,
    q: search.query,
    section,
    cce,
    claimType,
    kpi,
    onSearch: changed(search.onChange),
    clearSearch: () => { search.clear(); resetPage(); },
    setSection: changed(setSectionState),
    setCce: changed(setCceState),
    setClaimType: changed(setClaimTypeState),
    /** Section tile: toggles, and replaces a KPI tile so the tile count matches the list. */
    toggleSection: changed((v: string) => { setSectionState((prev) => (prev === v ? '' : v)); setKpiState(''); }),
    toggleKpi: changed((v: AccidentKpi) => { setKpiState((prev) => (prev === v ? '' : v)); setSectionState(''); }),
    clear: () => { reset(); resetPage(); },
    reset,
    hasActive: Boolean(search.input.trim() || section || cce || claimType || kpi),
  };
}

export type AccidentFilterState = ReturnType<typeof useAccidentFilters>;
