'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import { amountToCents } from '@/lib/limousineCharges';
import { OPTION_NAME_MAX } from '@/lib/limousineTrip';
import {
  cleanRateFieldInput, emptyRateValues, isRateFieldValueValid, RATE_FIELDS, rateKeyOf,
  type RateField, type RateSet, type RateValues,
} from '@/lib/limousineRates';

interface RateRow { vehicleType: string; values: RateValues }
interface OptionRow { id: string; name: string }
interface MatrixRow { name: string; optionId: string | null; saved: RateValues }
interface SaveRow { vehicleType: string; values: RateValues; addVehicleType?: boolean }

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

/** A rate column's kind: SGD amount or whole hours (General and Subcon Rates). */
type RateKind = Pick<RateField, 'kind'>;

/** A rate cell as read: "S$95" / "S$12.50" / "3 hrs" / "—". */
export function cellText(field: RateKind, v: string): string {
  if (field.kind === 'hours') return v.trim() ? `${v.trim()} hr${v.trim() === '1' ? '' : 's'}` : '—';
  const cents = amountToCents(v);
  if (cents === null) return '—';
  return `S$${cents % 100 ? (cents / 100).toFixed(2) : (cents / 100).toLocaleString('en-SG')}`;
}

const sameValues = (a: RateValues, b: RateValues) => RATE_FIELDS.every((f) => a[f.key].trim() === b[f.key].trim());
const putRates = async (set: RateSet, rows: SaveRow[]) => readJson(await fetch('/api/limousine/rates', {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ set, rows }),
}));

/** Rate table cell classes, shared with Subcon Rates so both read the same. */
export const RATE_TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 font-bold text-ink';
export const RATE_TD = 'border border-[var(--color-warm-border)] px-2 py-1.5';
const TH = RATE_TH;
const TD = RATE_TD;

/** A rate cell being edited: "S$ [ 95 ]" or "[ 3 ] hrs". */
export function RateInput({ id, label, field, value, onChange }: { id: string; label: string; field: RateKind; value: string; onChange: (v: string) => void }) {
  const ok = isRateFieldValueValid(field, value);
  const hours = field.kind === 'hours';
  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="flex items-center justify-center gap-1">
        {!hours && <span className="text-xs text-neutral-500" aria-hidden="true">S$</span>}
        <input id={id} inputMode={hours ? 'numeric' : 'decimal'} autoComplete="off" value={value} onChange={(e) => onChange(cleanRateFieldInput(field, e.target.value))} placeholder="—" aria-invalid={!ok}
          className={`dashboard-control h-8 ${hours ? 'w-16' : 'w-24'} rounded-md border bg-surface-raised px-2 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${ok ? 'border-[var(--color-control-border)]' : 'border-[var(--color-danger)]'}`} />
        {hours && <span className="text-xs text-neutral-500" aria-hidden="true">hrs</span>}
      </div>
    </>
  );
}

export default function RatesPanel({ title, set = 'standard' }: { title: string; set?: RateSet }) {
  const headingId = `lj-rates-heading-${set}`;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, RateValues>>({});
  const [adding, setAdding] = useState<{ name: string; values: RateValues } | null>(null);
  const [deleting, setDeleting] = useState<MatrixRow | null>(null);
  const [message, setMessage] = useState('');

  const types = useQuery<{ data: OptionRow[] }>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });
  const rates = useQuery<{ data: RateRow[] }>({
    queryKey: ['limousine-rates', set],
    queryFn: async () => readJson(await fetch(`/api/limousine/rates?set=${set}`)),
  });
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['limousine-options', 'VEHICLE_TYPE'] }),
    queryClient.invalidateQueries({ queryKey: ['limousine-rates'] }),
  ]);

  const savedByKey = new Map((rates.data?.data ?? []).map((r) => [rateKeyOf(r.vehicleType), r.values]));
  const rows: MatrixRow[] = (types.data?.data ?? []).map((t) => ({ name: t.name, optionId: t.id, saved: savedByKey.get(rateKeyOf(t.name)) ?? emptyRateValues() }));
  for (const r of rates.data?.data ?? []) {
    if (!rows.some((row) => rateKeyOf(row.name) === rateKeyOf(r.vehicleType))) rows.push({ name: r.vehicleType, optionId: null, saved: r.values });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  const valuesOf = (row: MatrixRow) => draft[rateKeyOf(row.name)] ?? row.saved;
  const changed = rows.filter((row) => draft[rateKeyOf(row.name)] && !sameValues(draft[rateKeyOf(row.name)], row.saved));
  const valid = rows.every((row) => RATE_FIELDS.every((f) => isRateFieldValueValid(f, valuesOf(row)[f.key])));

  const newName = adding?.name.trim().replace(/\s+/g, ' ') ?? '';
  const duplicate = Boolean(newName) && rows.some((row) => rateKeyOf(row.name) === rateKeyOf(newName));
  const addValid = Boolean(adding) && Boolean(newName) && !duplicate && RATE_FIELDS.every((f) => isRateFieldValueValid(f, adding!.values[f.key]));

  function setCell(row: MatrixRow, key: keyof RateValues, value: string) {
    setDraft((prev) => ({ ...prev, [rateKeyOf(row.name)]: { ...valuesOf(row), [key]: value } }));
    setMessage('');
  }

  function stopEditing() { setEditing(false); setDraft({}); save.reset(); }

  const save = useMutation({
    mutationFn: () => putRates(set, changed.map((row) => ({ vehicleType: row.name, values: valuesOf(row) }))),
    onSuccess: async () => {
      await refresh();
      setMessage(`Saved ${changed.length} row${changed.length === 1 ? '' : 's'}.`);
      setEditing(false); setDraft({});
    },
  });

  const add = useMutation({
    mutationFn: () => putRates(set, [{ vehicleType: newName, values: adding!.values, addVehicleType: true }]),
    onSuccess: async () => { await refresh(); setMessage(`Added ${newName}.`); setAdding(null); },
  });

  const remove = useMutation({
    mutationFn: async (row: MatrixRow) => (row.optionId
      ? readJson(await fetch(`/api/limousine/options/${row.optionId}`, { method: 'DELETE' }))
      : putRates(set, [{ vehicleType: row.name, values: emptyRateValues() }])),
    onSuccess: async (_data, row) => {
      setDraft((prev) => { const next = { ...prev }; delete next[rateKeyOf(row.name)]; return next; });
      setDeleting(null);
      await refresh();
      setMessage(`Deleted ${row.name}.`);
    },
  });

  const loading = rates.isLoading || types.isLoading;
  const loadError = rates.error ?? types.error;
  const actionError = save.error ?? add.error ?? remove.error;

  return (
    <section className="border-b border-[var(--color-warm-border)]" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div>
          <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">{title}</h3>
        </div>
        {!loading && !loadError && (editing ? (
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={stopEditing}>Cancel</Button>
            <Button type="button" disabled={!changed.length || !valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving...' : `Save changes${changed.length ? ` (${changed.length})` : ''}`}</Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={Boolean(adding)} onClick={() => { setAdding({ name: '', values: emptyRateValues() }); setMessage(''); add.reset(); }}>+ Add vehicle model</Button>
            {rows.length > 0 && <Button type="button" variant="outline" disabled={Boolean(adding)} onClick={() => { setEditing(true); setMessage(''); }}>Edit Charges</Button>}
          </div>
        ))}
      </div>

      {(message || actionError) && (
        <p role="status" className={`px-5 pt-3 text-xs ${actionError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{actionError?.message ?? message}</p>
      )}

      {loading ? <p className="px-5 py-8 text-sm text-neutral-500">Loading rates...</p>
        : loadError ? <EmptyState bare tone="error" title="Could not load rates" description={loadError.message} />
        : rows.length === 0 && !adding ? <EmptyState bare title="No vehicle models yet" description="Add a vehicle model to begin." />
        : (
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
                {rows.map((row) => {
                  const values = valuesOf(row);
                  const key = rateKeyOf(row.name);
                  return (
                    <tr key={row.name} className={changed.includes(row) ? 'bg-[var(--color-primary-100)]' : 'bg-surface-raised'}>
                      <th scope="row" className={`${TD} px-3 text-left font-semibold text-ink`}>
                        {row.name}
                        {!row.optionId && <span className="block text-xs font-medium text-[var(--status-warning-fg)]">No longer in the Vehicle type list</span>}
                      </th>
                      {RATE_FIELDS.map((f) => (
                        <td key={f.key} className={`${TD} text-center`}>
                          {editing
                            ? <RateInput id={`lj-rate-${key}-${f.key}`} label={`${row.name} — ${f.label}`} field={f} value={values[f.key]} onChange={(v) => setCell(row, f.key, v)} />
                            : <span className={values[f.key] ? 'font-medium text-ink' : 'text-neutral-400'}>{cellText(f, values[f.key])}</span>}
                        </td>
                      ))}
                      <td className={`${TD} text-center`}>
                        <Button type="button" variant="outline" size="sm" aria-label={`Delete ${row.name}`} title={row.optionId ? 'Delete this vehicle model and its rates' : 'Clear these leftover rates'} onClick={() => setDeleting(row)}>Delete</Button>
                      </td>
                    </tr>
                  );
                })}

                {adding && (
                  <tr className="bg-[var(--color-primary-100)]">
                    <th scope="row" className={`${TD} px-3 text-left align-top`}>
                      <label htmlFor="lj-rate-new-name" className="sr-only">New vehicle model name</label>
                      <input id="lj-rate-new-name" autoFocus maxLength={OPTION_NAME_MAX} autoComplete="off" value={adding.name} placeholder="e.g. Alphard"
                        onChange={(e) => { setAdding({ ...adding, name: e.target.value }); add.reset(); }} aria-invalid={duplicate}
                        className={`dashboard-control h-8 w-full min-w-[9rem] rounded-md border bg-surface-raised px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${duplicate ? 'border-[var(--color-danger)]' : 'border-[var(--color-control-border)]'}`} />
                      {duplicate && <span className="mt-1 block text-xs font-medium text-[var(--status-danger-fg)]">Already in the table</span>}
                    </th>
                    {RATE_FIELDS.map((f) => (
                      <td key={f.key} className={`${TD} text-center align-top`}>
                        <RateInput id={`lj-rate-new-${f.key}`} label={`New vehicle model — ${f.label}`} field={f} value={adding.values[f.key]} onChange={(v) => setAdding({ ...adding, values: { ...adding.values, [f.key]: v } })} />
                      </td>
                    ))}
                    <td className={`${TD} align-top`}>
                      <div className="flex justify-center gap-1">
                        <Button type="button" size="sm" disabled={!addValid || add.isPending} onClick={() => add.mutate()}>{add.isPending ? 'Adding...' : 'Add'}</Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => { setAdding(null); add.reset(); }}>Cancel</Button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {editing && !valid && <p className="mt-2 text-xs text-[var(--status-danger-fg)]">Use SGD amounts with up to 2 decimals, and whole hours for Minimum Disposal Hours.</p>}
          </div>
        )}

      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting)} loading={remove.isPending} variant="danger"
        title={`Delete ${deleting?.name ?? 'vehicle model'}?`}
        description={deleting?.optionId
          ? 'This removes the vehicle type and its rates; saved jobs are unchanged.'
          : 'This clears its rates only.'}
        confirmLabel="Delete" />
    </section>
  );
}
