'use client';

import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { UNASSIGNED_LABEL } from '../cceDisplay';
import { servicingOptions, type FacetCount } from './servicingStatus';

/** GET /api/fleet/facets payload. */
export interface FleetFacets {
  types: Array<FacetCount & { label: string }>;
  servicing: FacetCount[];
  cces: FacetCount[];
}

export interface FleetFilterValues {
  type: string;
  svc: string;
  cce: string;
  /** null = the tab has no "Assigned only" toggle (IDLE). */
  assigned: boolean | null;
}

interface FleetListingFiltersProps {
  values: FleetFilterValues;
  facets: FleetFacets | undefined;
  /** CCE code → display name. */
  personName: (code: string) => string;
  onChange: (key: 'type' | 'svc' | 'cce' | 'assigned', value: string | boolean) => void;
  onClear: () => void;
}

/** `__none__` is the facets' "no CCE" bucket (see /api/fleet/listingFilters). */
const UNASSIGNED_CCE = '__none__';

function cceOptions(facets: FleetFacets | undefined, personName: (code: string) => string) {
  const rows = (facets?.cces ?? []).map((c) => ({
    value: c.value,
    label: c.value === UNASSIGNED_CCE ? UNASSIGNED_LABEL : personName(c.value),
    count: c.count,
  }));
  const named = rows.filter((r) => r.value !== UNASSIGNED_CCE).toSorted((a, b) => a.label.localeCompare(b.label));
  return [{ value: '', label: 'All CCEs' }, ...named, ...rows.filter((r) => r.value === UNASSIGNED_CCE)];
}

function AssignedToggle({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label /* flat-allow: checkbox toggle control */ className="flex min-h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 bg-surface-raised px-3 text-xs font-medium text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-3.5 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-ink"
      />
      Assigned only
    </label>
  );
}

/** Type · servicing · CCE dropdowns (options and counts built from the data) and "Assigned only". */
export default function FleetListingFilters({ values, facets, personName, onChange, onClear }: FleetListingFiltersProps) {
  const typeOptions = [{ value: '', label: 'All types' }, ...(facets?.types ?? []).map((t) => ({ value: t.value, label: t.label, count: t.count }))];
  const active = Boolean(values.type || values.svc || values.cce || values.assigned);
  return (
    <>
      <Select facet aria-label="Filter by vehicle type" selectSize="sm" value={values.type} onChange={(e) => onChange('type', e.target.value)} options={typeOptions} hideWhenFewerThan={2} className="sm:w-36" />
      <Select facet aria-label="Filter by servicing status" selectSize="sm" value={values.svc} onChange={(e) => onChange('svc', e.target.value)} options={servicingOptions(facets?.servicing ?? [])} className="sm:w-40" />
      <Select facet aria-label="Filter by CCE" selectSize="sm" value={values.cce} onChange={(e) => onChange('cce', e.target.value)} options={cceOptions(facets, personName)} className="sm:w-44" />
      {values.assigned !== null && <AssignedToggle checked={values.assigned} onChange={(next) => onChange('assigned', next)} />}
      {active && <Button variant="ghost" size="sm" onClick={onClear}>Clear filters</Button>}
    </>
  );
}
