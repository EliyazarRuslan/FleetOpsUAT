'use client';

import Button from '@/components/ui/Button';
import { OPTION_NAME_MAX } from '@/lib/limousineTrip';
import { RATE_FIELDS, rateKeyOf } from '@/lib/limousineRates';
import { cellText } from '../_lib/rateCells';
import { focusOnMount } from '../_lib/focusOnMount';
import type { MatrixRow } from '../_lib/rateMatrix';
import { RATE_TD as TD, RATE_TH as TH, RateInput } from './RateInput';
import type { RatesMatrixEditor } from './useRatesMatrix';

/** One vehicle model: read-only cells, or inputs while editing. */
function RatesMatrixRow({ row, editor, changed }: { row: MatrixRow; editor: RatesMatrixEditor; changed: boolean }) {
  const values = editor.valuesOf(row);
  const key = rateKeyOf(row.name);
  return (
    <tr className={changed ? 'bg-[var(--color-primary-100)]' : 'bg-surface-raised'}>
      <th scope="row" className={`${TD} px-3 text-left font-semibold text-ink`}>
        {row.name}
        {!row.optionId && <span className="block text-xs font-medium text-[var(--status-warning-fg)]">No longer in the Vehicle type list</span>}
      </th>
      {RATE_FIELDS.map((f) => (
        <td key={f.key} className={`${TD} text-center`}>
          {editor.editing
            ? <RateInput id={`lj-rate-${key}-${f.key}`} label={`${row.name} — ${f.label}`} field={f} value={values[f.key]} onChange={(v) => editor.setCell(row, f.key, v)} />
            : <span className={values[f.key] ? 'font-medium text-ink' : 'text-neutral-400'}>{cellText(f, values[f.key])}</span>}
        </td>
      ))}
      <td className={`${TD} text-center`}>
        <Button type="button" variant="outline" size="sm" aria-label={`Delete ${row.name}`} title={row.optionId ? 'Delete this vehicle model and its rates' : 'Clear these leftover rates'} onClick={() => editor.setDeleting(row)}>Delete</Button>
      </td>
    </tr>
  );
}

/** The vehicle model being added: name, its rates, Add / Cancel. */
function NewVehicleModelRow({ editor }: { editor: RatesMatrixEditor }) {
  const { adding, duplicate, add } = editor;
  if (!adding) return null;
  return (
    <tr className="bg-[var(--color-primary-100)]">
      <th scope="row" className={`${TD} px-3 text-left align-top`}>
        <label htmlFor="lj-rate-new-name" className="sr-only">New vehicle model name</label>
        <input id="lj-rate-new-name" ref={focusOnMount} maxLength={OPTION_NAME_MAX} autoComplete="off" value={adding.name} placeholder="e.g. Alphard"
          onChange={(e) => { editor.editAdding({ ...adding, name: e.target.value }); add.reset(); }} aria-invalid={duplicate}
          className={`dashboard-control h-8 w-full min-w-[9rem] rounded-md border bg-surface-raised px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${duplicate ? 'border-[var(--color-danger)]' : 'border-[var(--color-control-border)]'}`} />
        {duplicate && <span className="mt-1 block text-xs font-medium text-[var(--status-danger-fg)]">Already in the table</span>}
      </th>
      {RATE_FIELDS.map((f) => (
        <td key={f.key} className={`${TD} text-center align-top`}>
          <RateInput id={`lj-rate-new-${f.key}`} label={`New vehicle model — ${f.label}`} field={f} value={adding.values[f.key]} onChange={(v) => editor.editAdding({ ...adding, values: { ...adding.values, [f.key]: v } })} />
        </td>
      ))}
      <td className={`${TD} align-top`}>
        <div className="flex justify-center gap-1">
          <Button type="button" size="sm" disabled={!editor.addValid || add.isPending} onClick={() => add.mutate()}>{add.isPending ? 'Adding...' : 'Add'}</Button>
          <Button type="button" variant="outline" size="sm" onClick={editor.cancelAdding}>Cancel</Button>
        </div>
      </td>
    </tr>
  );
}

/** Vehicle Model × rate columns, with the new-model row last. */
export default function RatesMatrixTable({ editor }: { editor: RatesMatrixEditor }) {
  const changed = new Set(editor.changed);
  return (
    <div className="overflow-x-auto p-4">
      <table className="w-full min-w-[58rem] border-collapse text-sm">
        <thead>
          <tr className="bg-[var(--color-cream)]">
            <th scope="col" className={`${TH} text-left`}>Vehicle Model</th>
            {RATE_FIELDS.map((f) => (
              <th key={f.key} scope="col" className={`${TH} text-center`}>
                {f.label}{'note' in f && <span className="block text-xs font-semibold text-neutral-500">({f.note})</span>}
              </th>
            ))}
            <th scope="col" className={`${TH} w-px text-center`}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {editor.rows.map((row) => <RatesMatrixRow key={row.name} row={row} editor={editor} changed={changed.has(row)} />)}
          <NewVehicleModelRow editor={editor} />
        </tbody>
      </table>
      {editor.editing && !editor.valid && <p className="mt-2 text-xs text-[var(--status-danger-fg)]">Use SGD amounts with up to 2 decimals, and whole hours for Minimum Disposal Hours.</p>}
    </div>
  );
}
