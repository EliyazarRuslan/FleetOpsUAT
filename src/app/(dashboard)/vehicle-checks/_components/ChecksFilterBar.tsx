'use client';

import type { FormEvent } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import { CONDITION_ROLES, type ConditionRole } from '@/lib/vehicleCondition/types';
import { ROLE_LABEL } from '../_lib/format';
import { normalizePlateInput, type ChecksFilters } from '../_lib/urlState';

interface ChecksFilterBarProps {
  value: ChecksFilters;
  onChange: (next: ChecksFilters) => void;
}

const ROLE_CHIPS: readonly { key: ConditionRole | ''; label: string }[] = [
  { key: '', label: 'All' },
  ...CONDITION_ROLES.map((r) => ({ key: r, label: ROLE_LABEL[r] })),
];

// flat-allow: filter chips keep their frame
const CHIP = 'dashboard-control interactive inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition-colors';

/**
 * Search band: plate + agreement are uncontrolled and apply on Search / Enter
 * (read from the form), dates, type and "new damage" apply at once. Keyed by
 * the URL values, so a back/forward navigation resets the typed text.
 */
export default function ChecksFilterBar({ value, onChange }: ChecksFilterBarProps) {
  return <FilterForm key={`${value.plate}|${value.agreement}`} value={value} onChange={onChange} />;
}

function FilterForm({ value, onChange }: ChecksFilterBarProps) {
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    onChange({
      ...value,
      plate: normalizePlateInput(String(data.get('plate') ?? '')),
      agreement: String(data.get('agreement') ?? '').trim(),
    });
  };
  const hasFilters = Boolean(value.plate || value.agreement || value.from || value.to || value.role || value.newDamage);

  return (
    <form role="search" aria-label="Filter vehicle checks" onSubmit={submit} className="flat-toolbar flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_auto_auto] lg:items-end">
        <Input
          label="Plate"
          name="plate"
          defaultValue={value.plate}
          placeholder="e.g. SNB4821K"
          autoComplete="off"
          // polish-allow:uppercase Plate filter input.
          className="font-medium uppercase tabular-nums"
        />
        <Input
          label="Agreement no."
          name="agreement"
          defaultValue={value.agreement}
          placeholder="e.g. CBVL2512002"
          autoComplete="off"
        />
        <Input
          label="From"
          type="date"
          name="from"
          value={value.from}
          max={value.to || undefined}
          onChange={(e) => onChange({ ...value, from: e.target.value })}
        />
        <Input
          label="To"
          type="date"
          name="to"
          value={value.to}
          min={value.from || undefined}
          onChange={(e) => onChange({ ...value, to: e.target.value })}
        />
        <Button type="submit" variant="primary">Search</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Check type" className="flex flex-wrap gap-2">
          {ROLE_CHIPS.map((chip) => {
            const active = value.role === chip.key;
            return (
              <button
                key={chip.label}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ ...value, role: chip.key })}
                className={cn('dashboard-touch',
                  CHIP,
                  active
                    ? 'border-[var(--color-charcoal)] bg-inverse text-on-inverse'
                    : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:bg-[var(--color-muted-bg)]',
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        <label className="interactive inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            role="switch"
            checked={value.newDamage}
            onChange={(e) => onChange({ ...value, newDamage: e.target.checked })}
            className="size-4 accent-[var(--color-danger)]"
          />
          New damage only
        </label>
        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => onChange({ plate: '', agreement: '', from: '', to: '', role: '', newDamage: false, page: 1 })}
          >
            Clear filters
          </Button>
        )}
      </div>
    </form>
  );
}
