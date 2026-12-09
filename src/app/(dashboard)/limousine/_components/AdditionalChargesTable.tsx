'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import { amountToCents } from '@/lib/limousineCharges';
import { ADDITIONAL_DESCRIPTION_MAX, ADDITIONAL_ITEM_MAX, isRateValueValid, type AdditionalCharge } from '@/lib/limousineRates';

export const ADDITIONAL_CHARGES_QUERY_KEY = ['limousine-additional-charges'];

interface Draft { id: string | null; item: string; charge: string; description: string }

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

const money = (v: string) => {
  const c = amountToCents(v);
  return c === null ? '—' : `S$${c % 100 ? (c / 100).toFixed(2) : c / 100}`;
};

const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 text-left font-bold text-ink';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 align-top';
const FIELD = 'dashboard-control w-full rounded-md border bg-surface-raised px-2 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink';

/** Additional charges: Item · Charge · Description. scope splits them by tab:
 *  'chauffeur' — the chauffeur rows (code CHAUFFEUR_…; Rates → Chauffeur, edit only);
 *  'other' — everything else (Rates → Disposal; rows can be added, edited, removed).
 *  A row the pricing reads (it has a code) can be edited but not removed. */
export default function AdditionalChargesTable({ scope = 'other' }: { scope?: 'chauffeur' | 'other' }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<AdditionalCharge | null>(null);
  const [message, setMessage] = useState('');

  const charges = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/additional-charges')),
  });
  const isChauffeurRow = (r: AdditionalCharge) => Boolean(r.code?.startsWith('CHAUFFEUR_'));
  const rows = (charges.data?.data ?? []).filter((r) => (scope === 'chauffeur' ? isChauffeurRow(r) : !isChauffeurRow(r)));
  const draftValid = Boolean(draft && draft.item.trim() && draft.charge.trim() && isRateValueValid(draft.charge));

  const save = useMutation({
    mutationFn: async (d: Draft) => readJson(await fetch('/api/limousine/additional-charges', {
      method: d.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(d.id ? { id: d.id } : {}), item: d.item, charge: d.charge, description: d.description }),
    })),
    onSuccess: async (_data, d) => {
      await queryClient.invalidateQueries({ queryKey: ADDITIONAL_CHARGES_QUERY_KEY });
      setMessage(d.id ? `Saved ${d.item.trim()}.` : `Added ${d.item.trim()}.`);
      setDraft(null);
    },
  });
  const remove = useMutation({
    mutationFn: async (row: AdditionalCharge) => readJson(await fetch(`/api/limousine/additional-charges?id=${row.id}`, { method: 'DELETE' })),
    onSuccess: async (_data, row) => {
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: ADDITIONAL_CHARGES_QUERY_KEY });
      setMessage(`Removed ${row.item}.`);
    },
  });
  const error = save.error ?? remove.error;

  const startEdit = (row: AdditionalCharge) => { setDraft({ id: row.id, item: row.item, charge: row.charge, description: row.description }); setMessage(''); save.reset(); };
  const editRow = (d: Draft) => (
    <tr key={d.id ?? 'new'} className="bg-[var(--color-primary-100)]">
      <td className={TD}>
        <label htmlFor="lj-addl-item" className="sr-only">Item</label>
        <input id="lj-addl-item" autoFocus maxLength={ADDITIONAL_ITEM_MAX} value={d.item} placeholder="e.g. Child seat" onChange={(e) => setDraft({ ...d, item: e.target.value })} className={`${FIELD} border-neutral-200 font-semibold`} />
      </td>
      <td className={TD}>
        <label htmlFor="lj-addl-charge" className="sr-only">Charge (S$)</label>
        <div className="flex items-center gap-1">
          <span className="text-xs text-neutral-500" aria-hidden="true">S$</span>
          <input id="lj-addl-charge" inputMode="decimal" autoComplete="off" value={d.charge} placeholder="0.00" aria-invalid={!isRateValueValid(d.charge)}
            onChange={(e) => setDraft({ ...d, charge: e.target.value.replace(/[^\d.]/g, '') })}
            className={`${FIELD} w-24 text-right ${isRateValueValid(d.charge) ? 'border-neutral-200' : 'border-[var(--color-danger)]'}`} />
        </div>
      </td>
      <td className={TD}>
        <label htmlFor="lj-addl-description" className="sr-only">Description</label>
        <input id="lj-addl-description" maxLength={ADDITIONAL_DESCRIPTION_MAX} value={d.description} placeholder="What the charge is for" onChange={(e) => setDraft({ ...d, description: e.target.value })} className={`${FIELD} border-neutral-200`} />
      </td>
      <td className={`${TD} whitespace-nowrap`}>
        <div className="flex gap-1">
          <Button type="button" size="sm" disabled={!draftValid || save.isPending} onClick={() => save.mutate(d)}>{save.isPending ? 'Saving...' : 'Save'}</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => { setDraft(null); save.reset(); }}>Cancel</Button>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">{scope === 'chauffeur' ? 'Chauffeur additional charges' : 'Additional charges'}</h3>
          <p className="mt-0.5 text-xs text-neutral-500"></p>
        </div>
        {scope === 'other' && <Button type="button" variant="outline" size="sm" disabled={Boolean(draft) || charges.isLoading || charges.isError} onClick={() => { setDraft({ id: null, item: '', charge: '', description: '' }); setMessage(''); save.reset(); }}>+ Add row</Button>}
      </div>
      {(message || error) && <p role="status" className={`text-xs ${error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{error?.message ?? message}</p>}

      {charges.isLoading ? <p className="text-sm text-neutral-500">Loading additional charges...</p>
        : charges.isError ? <EmptyState bare tone="error" title="Could not load additional charges" description={charges.error.message} />
        : rows.length === 0 && !draft ? <EmptyState bare title="No additional charges yet" description={scope === 'chauffeur' ? 'No chauffeur charges.' : 'Add a row to start.'} />
        : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--color-cream)]">
                  <th scope="col" className={TH}>Item</th>
                  <th scope="col" className={`${TH} w-40`}>Charge</th>
                  <th scope="col" className={TH}>Description</th>
                  <th scope="col" className={`${TH} w-px`}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (draft?.id === row.id ? editRow(draft) : (
                  <tr key={row.id} className="bg-surface-raised">
                    <td className={`${TD} font-semibold text-ink`}>
                      {row.item}
                    </td>
                    <td className={`${TD} font-medium text-ink`}>{money(row.charge)}</td>
                    <td className={`${TD} text-neutral-700`}>{row.description || <span className="text-neutral-400">—</span>}</td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <div className="flex gap-1">
                        <Button type="button" variant="outline" size="sm" disabled={Boolean(draft)} onClick={() => startEdit(row)}>Edit</Button>
                        {!row.code && <Button type="button" variant="outline" size="sm" disabled={Boolean(draft)} aria-label={`Delete ${row.item}`} onClick={() => setRemoving(row)}>Delete</Button>}
                      </div>
                    </td>
                  </tr>
                )))}
                {draft && !draft.id && editRow(draft)}
              </tbody>
            </table>
          </div>
        )}

      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)} loading={remove.isPending} variant="danger"
        title={`Remove ${removing?.item ?? 'charge'}?`} description="The row is removed from Additional charges." confirmLabel="Remove" />
    </div>
  );
}
