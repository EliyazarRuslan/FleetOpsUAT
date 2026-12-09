'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { formatJobDate } from '@/lib/limousineTrip';
import { HOLIDAY_NAME_MAX, weekdayOf, type PublicHoliday } from '@/lib/publicHolidays';

const QUERY_KEY = ['public-holidays'];
const TH = 'border border-[var(--color-warm-border)] px-3 py-2 text-left font-bold text-ink';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2';

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

/** Admin → Public Holidays: the company-wide list (fc_public_holidays). */
export default function PublicHolidaysPanel({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const thisYear = String(new Date().getFullYear());
  const [year, setYear] = useState(thisYear);
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<PublicHoliday | null>(null);
  const [message, setMessage] = useState('');

  const holidays = useQuery<{ data: PublicHoliday[] }>({ queryKey: QUERY_KEY, queryFn: async () => readJson(await fetch('/api/public-holidays')) });
  const all = holidays.data?.data ?? [];
  const years = [...new Set([thisYear, ...all.map((h) => h.date.slice(0, 4))])].sort();
  const shown = all.filter((h) => h.date.startsWith(year));
  const taken = all.find((h) => h.date === date);

  const add = useMutation({
    mutationFn: async () => readJson(await fetch('/api/public-holidays', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, name }),
    })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      setMessage(`Added ${formatJobDate(date)} — ${name.trim()}.`);
      setYear(date.slice(0, 4)); setDate(''); setName('');
    },
  });
  const remove = useMutation({
    mutationFn: async (h: PublicHoliday) => readJson(await fetch(`/api/public-holidays?id=${h.id}`, { method: 'DELETE' })),
    onSuccess: async (_data, h) => {
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      setMessage(`Removed ${formatJobDate(h.date)} — ${h.name}.`);
    },
  });
  const error = add.error ?? remove.error;

  return (
    <section className="card overflow-hidden p-0" aria-label="Public holidays">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
          Public Holiday List, add days for future references.
        </p>
        {canEdit && (
          <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (date && name.trim() && !taken) add.mutate(); }}>
            <Input id="ph-date" className="w-44" label="Date" type="date" value={date} onChange={(e) => { setDate(e.target.value); add.reset(); setMessage(''); }}
              error={taken ? `Already: ${taken.name}` : undefined} />
            <Input id="ph-name" className="min-w-0 flex-1 basis-56" label="Holiday name" maxLength={HOLIDAY_NAME_MAX} autoComplete="off" value={name}
              onChange={(e) => { setName(e.target.value); add.reset(); setMessage(''); }} placeholder="e.g. Deepavali (in lieu)" />
            <Button type="submit" disabled={!date || !name.trim() || Boolean(taken) || add.isPending}>{add.isPending ? 'Adding...' : 'Add holiday'}</Button>
          </form>
        )}
      </div>

      {(message || error) && <p role="status" className={`px-5 pt-3 text-xs ${error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{error?.message ?? message}</p>}

      {holidays.isLoading ? <p className="px-5 py-8 text-sm text-neutral-500">Loading public holidays...</p>
        : holidays.isError ? <EmptyState bare tone="error" title="Could not load public holidays" description={holidays.error.message} />
        : (
          <div className="p-4">
            <div className="mb-3 flex items-end justify-between gap-3">
              <Select id="ph-year" className="w-32" label="Year" options={years.map((y) => ({ value: y, label: y }))} value={year} onChange={(e) => setYear(e.target.value)} />
              <p className="pb-2 text-xs text-neutral-500">{shown.length} public holiday{shown.length === 1 ? '' : 's'} in {year}</p>
            </div>
            {shown.length === 0 ? <EmptyState bare title={`No public holidays in ${year}`} description={canEdit ? 'Add them above.' : 'Ask an admin to add them.'} /> : (
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-[var(--color-cream)]">
                    <th scope="col" className={TH}>Date</th>
                    <th scope="col" className={TH}>Day</th>
                    <th scope="col" className={TH}>Holiday</th>
                    {canEdit && <th scope="col" className={`${TH} w-px`}><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((h) => (
                    <tr key={h.id} className="bg-surface-raised">
                      <td className={`${TD} whitespace-nowrap font-medium text-ink`}>{formatJobDate(h.date)}</td>
                      <td className={`${TD} text-neutral-600`}>{weekdayOf(h.date)}</td>
                      <td className={`${TD} text-ink`}>{h.name}</td>
                      {canEdit && (
                        <td className={`${TD} px-2 py-1.5 text-center`}>
                          <Button type="button" variant="outline" size="sm" aria-label={`Delete ${h.name} on ${formatJobDate(h.date)}`} onClick={() => setRemoving(h)}>Delete</Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)} loading={remove.isPending} variant="danger"
        title={removing ? `Remove ${removing.name} (${formatJobDate(removing.date)})?` : 'Remove public holiday?'}
        description="Breakdown-roster payouts, timesheets, detailing carry-forward and limousine pricing will stop treating this date as a public holiday."
        confirmLabel="Remove holiday" />
    </section>
  );
}
