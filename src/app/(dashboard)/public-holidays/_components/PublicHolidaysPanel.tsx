'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import QueryState from '@/components/ui/QueryState';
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

function HolidayTable({ shown, canEdit, onDelete }: { shown: PublicHoliday[]; canEdit: boolean; onDelete: (h: PublicHoliday) => void }) {
  return (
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
                <Button type="button" variant="outline" size="sm" aria-label={`Delete ${h.name} on ${formatJobDate(h.date)}`} onClick={() => onDelete(h)}>Delete</Button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function YearHolidays({ all, thisYear, year, onYearChange, canEdit, onDelete }: {
  all: PublicHoliday[]; thisYear: string; year: string; onYearChange: (year: string) => void; canEdit: boolean; onDelete: (h: PublicHoliday) => void;
}) {
  const years = [...new Set([thisYear, ...all.map((h) => h.date.slice(0, 4))])].sort();
  const shown = all.filter((h) => h.date.startsWith(year));
  return (
    <div className="p-4">
      <div className="mb-3 flex items-end justify-between gap-3">
        <Select id="ph-year" className="w-32" label="Year" options={years.map((y) => ({ value: y, label: y }))} value={year} onChange={(e) => onYearChange(e.target.value)} />
        <p className="pb-2 text-xs text-neutral-500">{shown.length} public holiday{shown.length === 1 ? '' : 's'} in {year}</p>
      </div>
      {shown.length === 0
        ? <EmptyState bare title={`No public holidays in ${year}`} description={canEdit ? 'Add them above.' : 'Ask an admin to add them.'} />
        : <HolidayTable shown={shown} canEdit={canEdit} onDelete={onDelete} />}
    </div>
  );
}

function AddHolidayForm({ date, name, taken, pending, onDate, onName, onSubmit }: {
  date: string; name: string; taken: PublicHoliday | undefined; pending: boolean;
  onDate: (date: string) => void; onName: (name: string) => void; onSubmit: () => void;
}) {
  const ready = Boolean(date && name.trim()) && !taken;
  return (
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
    <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (ready) onSubmit(); }}>
      <Input id="ph-date" className="w-44" label="Date" type="date" value={date} onChange={(e) => onDate(e.target.value)}
        error={taken ? `Already: ${taken.name}` : undefined} />
      <Input id="ph-name" className="min-w-0 flex-1 basis-56" label="Holiday name" maxLength={HOLIDAY_NAME_MAX} autoComplete="off" value={name}
        onChange={(e) => onName(e.target.value)} placeholder="e.g. Deepavali (in lieu)" />
      <Button type="submit" disabled={!ready || pending}>{pending ? 'Adding...' : 'Add holiday'}</Button>
    </form>
  );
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
  const editDraft = (apply: () => void) => { apply(); add.reset(); setMessage(''); };

  return (
    <section className="card overflow-hidden p-0" aria-label="Public holidays">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
          Public Holiday List, add days for future references.
        </p>
        {canEdit && (
          <AddHolidayForm date={date} name={name} taken={taken} pending={add.isPending}
            onDate={(v) => editDraft(() => setDate(v))} onName={(v) => editDraft(() => setName(v))} onSubmit={() => add.mutate()} />
        )}
      </div>

      {(message || error) && <p role="status" className={`px-5 pt-3 text-xs ${error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{error?.message ?? message}</p>}

      <QueryState
        bare
        query={holidays}
        what="public holidays"
        errorTitle="Could not load public holidays"
        hasData={all.length > 0}
      >
        <YearHolidays all={all} thisYear={thisYear} year={year} onYearChange={setYear} canEdit={canEdit} onDelete={setRemoving} />
      </QueryState>

      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)} loading={remove.isPending} variant="danger"
        title={removing ? `Remove ${removing.name} (${formatJobDate(removing.date)})?` : 'Remove public holiday?'}
        description="Breakdown-roster payouts, timesheets, detailing carry-forward and limousine pricing will stop treating this date as a public holiday."
        confirmLabel="Remove holiday" />
    </section>
  );
}
