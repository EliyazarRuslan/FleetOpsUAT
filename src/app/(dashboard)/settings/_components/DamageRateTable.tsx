'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import StatusBadge from '@/components/ui/StatusBadge';
import type { RateRow } from '@/lib/damageBilling/engineTypes';
import {
  CATEGORY_LABELS, PRICE_TABLE_LABELS, UNIT_LABELS, parseRateInput, rateInputText, type RateGroup,
} from '@/lib/damageBilling/rateCard';

interface RatePatch {
  rate: number | null;
  active: boolean;
}

type SaveRate = (row: RateRow, patch: RatePatch) => void;

/** One category: a small table of its rows. */
export default function DamageRateTable({ group, onSave, pending }: { group: RateGroup; onSave: SaveRate; pending: boolean }) {
  const headingId = `damage-rates-${group.category.toLowerCase()}`;
  return (
    <section aria-labelledby={headingId} className="overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-surface-raised">
      <h3 id={headingId} className="border-b border-neutral-100 bg-neutral-50/80 px-4 py-2.5 text-xs font-semibold text-ink">
        {CATEGORY_LABELS[group.category]}
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="label-th px-4 py-2 text-left">Item</th>
              <th className="label-th w-36 px-4 py-2 text-left">Price table</th>
              <th className="label-th w-28 px-4 py-2 text-left">Unit</th>
              <th className="label-th w-64 px-4 py-2 text-left">Rate (SGD)</th>
              <th className="label-th w-20 px-4 py-2 text-right">Active</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {group.rates.map((row) => (
              <DamageRateRow key={row.code} row={row} onSave={onSave} pending={pending} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DamageRateRow({ row, onSave, pending }: { row: RateRow; onSave: SaveRate; pending: boolean }) {
  const active = row.active !== false;
  return (
    <tr className={active ? 'hover:bg-neutral-50/50' : 'bg-neutral-50/60 text-neutral-500'}>
      <td className="px-4 py-2.5">
        <span className="font-medium text-ink">{row.label}</span>
        <span className="block font-mono text-2xs text-neutral-500">{row.code}</span>
      </td>
      <td className="px-4 py-2.5 text-neutral-700">{PRICE_TABLE_LABELS[row.priceTable]}</td>
      <td className="px-4 py-2.5 text-neutral-700">{UNIT_LABELS[row.unit]}</td>
      <td className="px-4 py-2.5">
        <RateCell row={row} pending={pending} onSave={(rate) => onSave(row, { rate, active })} />
      </td>
      <td className="px-4 py-2.5 text-right">
        <ActiveSwitch label={row.label} active={active} disabled={pending} onToggle={() => onSave(row, { rate: row.rate, active: !active })} />
      </td>
    </tr>
  );
}

/** Rate editor: blank = "Price needed". Clearing a set price asks first. */
function RateCell({ row, pending, onSave }: { row: RateRow; pending: boolean; onSave: (rate: number | null) => void }) {
  const [text, setText] = useState(() => rateInputText(row.rate));
  const [confirmClear, setConfirmClear] = useState(false);
  const parsed = parseRateInput(text);
  const dirty = !parsed.ok || parsed.rate !== row.rate;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed.ok || !dirty) return;
    if (parsed.rate === null) setConfirmClear(true);
    else onSave(parsed.rate);
  };

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <span className="text-neutral-500" aria-hidden>SGD</span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={`Rate for ${row.label}`}
        aria-invalid={!parsed.ok}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="—"
        className="h-8 w-24 rounded-md border border-neutral-200 px-2 text-right font-mono text-xs focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-[invalid=true]:border-[var(--status-danger-fg)]"
      />
      {row.rate === null && <StatusBadge tone="warning" size="sm">Price needed</StatusBadge>}
      <Button type="submit" variant="ghost" size="compact" disabled={!dirty || !parsed.ok || pending} aria-label={`Save rate for ${row.label}`}>
        Save
      </Button>
      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => { setConfirmClear(false); onSave(null); }}
        title="Mark as price needed?"
        description={`${row.label} will have no price. Settlements that use it cannot be signed until a CCE prices the line.`}
        confirmLabel="Clear price"
        variant="warning"
      />
    </form>
  );
}

function ActiveSwitch({ label, active, disabled, onToggle }: { label: string; active: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={`${label} active`}
      disabled={disabled}
      onClick={onToggle}
      className="interactive dashboard-touch group/switch inline-flex w-11 shrink-0 items-center rounded-full disabled:cursor-not-allowed"
    >
      <span aria-hidden className={`inline-flex h-6 w-11 items-center rounded-full border transition-colors group-disabled/switch:border-warm-border group-disabled/switch:bg-disabled-bg ${
        active ? 'group-enabled/switch:border-[var(--color-primary-dark)] group-enabled/switch:bg-[var(--color-primary)]' : 'group-enabled/switch:border-[var(--color-warm-border)] group-enabled/switch:bg-neutral-200'
      }`}>
        <span aria-hidden className={`inline-block size-5 rounded-full ${disabled ? 'bg-disabled-fg shadow-none' : 'bg-surface-raised shadow'} transition-transform ${active ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </span>
    </button>
  );
}
