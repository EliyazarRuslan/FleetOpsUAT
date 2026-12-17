'use client';

import { useId } from 'react';
import Button from '@/components/ui/Button';
import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import { CLAIM_STATUS_LABELS, optionsOf, SEVERITY_LABELS } from '@/lib/accidents/labels';
import { STATUS_LABELS } from '@/lib/accidents/vocabulary';
import { hasIncidentFilters } from '../../_lib/incidentFilters';
import type { IncidentListState } from '../../_lib/useIncidentList';

const STATUS_OPTIONS = [{ label: 'All statuses', value: '' }, { label: 'Open (not cleared)', value: 'OPEN' }, ...optionsOf(STATUS_LABELS)];
const SEVERITY_OPTIONS = [{ label: 'All severities', value: '' }, ...optionsOf(SEVERITY_LABELS)];
const CLAIM_OPTIONS = [{ label: 'All claim states', value: '' }, ...optionsOf(CLAIM_STATUS_LABELS)];

const DATE_CLS =
  'h-9 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm tabular-nums text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink';

function DateRange({ list }: { list: IncidentListState }) {
  const id = useId();
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">Accident date</legend>
      <label htmlFor={`${id}-from`} className="text-xs font-medium text-neutral-700">From</label>
      <input id={`${id}-from`} type="date" value={list.filters.from} max={list.filters.to || undefined} onChange={(e) => list.setters.from(e.target.value || null)} className={DATE_CLS} />
      <label htmlFor={`${id}-to`} className="text-xs font-medium text-neutral-700">to</label>
      <input id={`${id}-to`} type="date" value={list.filters.to} min={list.filters.from || undefined} onChange={(e) => list.setters.to(e.target.value || null)} className={DATE_CLS} />
    </fieldset>
  );
}

/** Search + status / severity / claim / accident-date filters of the Incidents view (all in the URL). */
export default function IncidentFilters({ list }: { list: IncidentListState }) {
  const { filters, setters, search } = list;
  return (
    <div data-toolbar className="flex flex-col items-stretch gap-3 lg:flex-row lg:flex-wrap lg:items-center">
      <div className="min-w-0 lg:w-64">
        <SearchInput
          inputSize="md"
          placeholder="Search plate or incident no."
          value={search.input}
          onChange={(e) => search.onChange(e.target.value)}
          onClear={search.clear}
          aria-label="Search incidents by plate or incident number"
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex lg:flex-wrap">
        <Select facet aria-label="Filter by status" options={STATUS_OPTIONS} value={filters.status} onChange={(e) => setters.status(e.target.value || null)} className="lg:w-48" />
        <Select facet aria-label="Filter by severity" options={SEVERITY_OPTIONS} value={filters.severity} onChange={(e) => setters.severity(e.target.value || null)} className="lg:w-40" />
        <Select facet aria-label="Filter by claim status" options={CLAIM_OPTIONS} value={filters.claimStatus} onChange={(e) => setters.claimStatus(e.target.value || null)} className="lg:w-44" />
      </div>
      <DateRange list={list} />
      {hasIncidentFilters({ ...filters, q: search.input }) && <Button variant="secondary" onClick={list.clear}>Clear filters</Button>}
    </div>
  );
}
