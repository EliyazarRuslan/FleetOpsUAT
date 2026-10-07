'use client';

import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import Textarea from '@/components/ui/textarea';
import { formatJobDate, formatTimeRange, hhmmToTime } from '@/lib/limousineTrip';
import {
  CHAUFFEUR_LOCATION_MAX, CHAUFFEUR_NOTES_MAX, chauffeurEndDate, chauffeurFareInput, chauffeurJobStatus,
  type ChauffeurJob, type ChauffeurJobStatus,
} from '@/lib/chauffeurJobs';
import { companyOfCustomerName, jobRowMatches, jobRowStatusMatches, sortJobRows, type JobRow } from '../_lib/jobList';
import JobListControls, { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './JobListControls';
import CustomerAccountField,{ type CustomerAccount } from './CustomerAccountField';
import JobChargesPanel from './JobChargesPanel';
import OptionPickerField from './OptionPickerField';

/** Limousine page → Chauffeur section: + New Chauffeur Job, Existing jobs,
 *  Completed jobs. A chauffeur service on its own (no vehicle); its charges
 *  come from Rates → Chauffeur. */
export type ChauffeurJobsView = 'new' | 'edit' | 'existing' | 'completed';

const QUERY_KEY = ['chauffeur-jobs'];
const STATUS_LABEL: Record<ChauffeurJobStatus, string> = { UNASSIGNED: 'Unassigned', ASSIGNED: 'Assigned', COMPLETED: 'Completed' };
const STATUS_TONE: Record<ChauffeurJobStatus, 'warning' | 'info' | 'success'> = { UNASSIGNED: 'warning', ASSIGNED: 'info', COMPLETED: 'success' };

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

/** "0900hrs – 1700hrs", or across midnight "2200hrs – 6 Oct 2026 0200hrs". */
const spanOf = (j: Pick<ChauffeurJob, 'jobDate' | 'startTime' | 'endTime'>) =>
  formatTimeRange(j.startTime, j.endTime, { pickupDate: j.jobDate, dropoffDate: chauffeurEndDate(j.jobDate, j.startTime, j.endTime) });

interface FormState { accountText: string; account: CustomerAccount | null; customerName: string; customerPhone: string; jobDate: string; startTime: string; endTime: string; driverName: string; location: string; enteringMalaysia: boolean; notes: string }
const emptyForm: FormState = { accountText: '', account: null, customerName: '', customerPhone: '', jobDate: '', startTime: '', endTime: '', driverName: '', location: '', enteringMalaysia: false, notes: '' };
/** Prefill from a saved job; the account is re-linked by id (null if it no longer exists). */
const formOf = (j: ChauffeurJob, account: CustomerAccount | null): FormState => ({
  accountText: account?.company_name ?? j.accountName, account, customerName: j.customerName, customerPhone: j.customerPhone,
  jobDate: j.jobDate, startTime: j.startTime.replace(':', ''), endTime: j.endTime.replace(':', ''),
  driverName: j.driverName, location: j.location, enteringMalaysia: j.enteringMalaysia, notes: j.notes,
});

/** The New / Edit Chauffeur Job form. */
function ChauffeurJobForm({ editing, editingAccount, onDone, onCreateAccount, linkAccount }: {
  editing?: ChauffeurJob; editingAccount?: CustomerAccount | null; onDone?: (message: string) => void; onCreateAccount: (companyName: string) => void;
  /** An account just created from this form's not-in-record prompt — selected when it arrives. */
  linkAccount?: CustomerAccount | null;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(() => (editing ? formOf(editing, editingAccount ?? null) : emptyForm));
  // Link a newly created account the moment it is handed back (adjust state on prop change).
  const [linkedSeen, setLinkedSeen] = useState(linkAccount ?? null);
  if (linkAccount && linkAccount !== linkedSeen) {
    setLinkedSeen(linkAccount);
    setForm((f) => ({ ...f, account: linkAccount, accountText: linkAccount.company_name }));
  }
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<FormState>) => { setForm((f) => ({ ...f, ...patch })); setMessage(''); };

  const start = hhmmToTime(form.startTime);
  const end = hhmmToTime(form.endTime);
  const sameTime = Boolean(start && end && start === end);
  const ready = Boolean(form.account && form.jobDate && start && end && !sameTime);

  const save = useMutation({
    mutationFn: async () => readJson(await fetch(editing ? `/api/chauffeur-jobs/${editing.id}` : '/api/chauffeur-jobs', {
      method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: form.account?.id, customerName: form.customerName, customerPhone: form.customerPhone, jobDate: form.jobDate, startTime: start, endTime: end, driverName: form.driverName, location: form.location, enteringMalaysia: form.enteringMalaysia, notes: form.notes }),
    })),
    onSuccess: async (data: { data: ChauffeurJob }) => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      if (editing) { onDone?.(`Saved chauffeur job #${data.data.jobCode}${chauffeurJobStatus(data.data) === 'COMPLETED' ? ' — still Completed' : ''}.`); return; }
      setForm(emptyForm);
      setMessage(`Chauffeur job #${data.data.jobCode} created.`);
    },
  });
  const remove = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/chauffeur-jobs/${editing!.id}`, { method: 'DELETE' })),
    onSuccess: async () => { setConfirmDelete(false); await queryClient.invalidateQueries({ queryKey: QUERY_KEY }); onDone?.(`Chauffeur job #${editing!.jobCode} deleted.`); },
  });
  // Unassign — blank the saved driver; the job reads Unassigned until one is set again.
  const unassign = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/chauffeur-jobs/${editing!.id}/unassign`, { method: 'POST' })),
    onSuccess: async () => {
      setForm((f) => ({ ...f, driverName: '' }));
      setMessage('Job unassigned — driver cleared.');
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
  const error = save.error ?? remove.error ?? unassign.error;
  // A Completed job can still be edited — it stays Completed (no Unassign / Delete).
  const completed = Boolean(editing && chauffeurJobStatus(editing) === 'COMPLETED');

  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}>
      {editing && (
        <div className="sm:col-span-2 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-end gap-3">
            <Input id="cj-job-code" className="w-48" label="Job ID" readOnly value={editing.jobCode} />
            {completed && <span className="pb-2"><StatusBadge status="Completed" tone="success" size="sm" /></span>}
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
            <Button type="button" variant="outline" onClick={() => onDone?.('')}>Back to jobs</Button>
            {!completed && <>
              <Button type="button" variant="outline" disabled={!editing.driverName || unassign.isSuccess} loading={unassign.isPending}
                title={editing.driverName && !unassign.isSuccess ? 'Clear the driver — the job becomes Unassigned' : 'Already unassigned'} onClick={() => unassign.mutate()}>Unassign</Button>
              <Button type="button" variant="danger" onClick={() => setConfirmDelete(true)}>Delete job</Button>
            </>}
          </div>
        </div>
      )}
      <div className="sm:col-span-2"><CustomerAccountField text={form.accountText} onTextChange={(t) => set({ accountText: t })} selected={form.account} onSelect={(a) => set({ account: a })} onCreateAccount={onCreateAccount} /></div>
      {editing && !editingAccount && !form.account && <p className="sm:col-span-2 text-xs text-[var(--color-warning)]">The saved account ({editing.accountName || 'none'}) was not found — select the customer account again.</p>}
      <Input id="cj-customer-name" label="Customer name" maxLength={200} autoComplete="off" value={form.customerName} onChange={(e) => set({ customerName: e.target.value })} placeholder="" />
      <Input id="cj-customer-phone" label="Customer phone No." type="tel" inputMode="tel" autoComplete="off" value={form.customerPhone} onChange={(e) => set({ customerPhone: e.target.value })} placeholder="" />
      <Input id="cj-date" label="Job date" required type="date" value={form.jobDate} onChange={(e) => set({ jobDate: e.target.value })} />
      <span className="hidden sm:block" aria-hidden="true" />
      <Input id="cj-start" label="Start time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" placeholder="HHMM" value={form.startTime}
        onChange={(e) => set({ startTime: e.target.value.replace(/\D/g, '').slice(0, 4) })}
        error={form.startTime.length === 4 && !start ? 'Use 0000–2359' : undefined} />
      <Input id="cj-end" label="End time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" placeholder="HHMM" value={form.endTime}
        onChange={(e) => set({ endTime: e.target.value.replace(/\D/g, '').slice(0, 4) })}
        error={form.endTime.length === 4 && !end ? 'Use 0000–2359' : sameTime ? 'End time must differ from the start' : undefined}
        hint={start && end && !sameTime && form.jobDate ? spanOf({ jobDate: form.jobDate, startTime: start, endTime: end }) : 'Earlier than the start = the next day'} />
      <OptionPickerField kind="DRIVER" required={false} value={form.driverName} onChange={(v) => set({ driverName: v })} />
      <Input id="cj-location" label="Location" maxLength={CHAUFFEUR_LOCATION_MAX} autoComplete="off" value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="Reporting location" />
      <div className="sm:col-span-2 flex flex-col gap-1.5">
        <span id="cj-malaysia" className="label-th">Chauffeur Entering Malaysia</span>
        <div role="radiogroup" aria-labelledby="cj-malaysia" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
          {[true, false].map((opt, i) => (
            <button key={String(opt)} type="button" role="radio" aria-checked={form.enteringMalaysia === opt} onClick={() => set({ enteringMalaysia: opt })}
              className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${form.enteringMalaysia === opt ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
              {opt ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
      </div>
      <div className="sm:col-span-2"><Textarea label="Job notes" rows={3} maxLength={CHAUFFEUR_NOTES_MAX} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="" /></div>
      {!editing && (
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Creating...' : 'Create job'}</Button>
        </div>
      )}
      {(message || error) && <p role="status" className={`sm:col-span-2 text-xs ${error ? 'text-red-600' : 'text-emerald-700'}`}>{error?.message ?? message}</p>}
      {editing && (
        <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} variant="danger"
          title={`Delete chauffeur job #${editing.jobCode}?`} description="The job and its charges are removed permanently." confirmLabel="Delete job" />
      )}
    </form>
  );
}

/** The ▾ panel under a chauffeur-job row — the job's stored details (as on Limousine). */
function ChauffeurJobDetails({ job: j, id }: { job: ChauffeurJob; id: string }) {
  const details: [string, ReactNode][] = [
    ['Job ID', `#${j.jobCode}`],
    ['Customer', [j.customerName, j.customerPhone].filter(Boolean).join(' · ') || '—'],
    ['Driver', j.driverName || '—'],
    ['Location', j.location || '—'],
    ['Entering Malaysia', j.enteringMalaysia ? 'Yes' : 'No'],
    ['Job notes', j.notes ? <span className="whitespace-pre-wrap">{j.notes}</span> : '—'],
  ];
  return (
    <dl id={id} className="mt-2 grid gap-x-4 gap-y-1.5 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
      {details.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="label-th pt-0.5">{label}</dt>
          <dd className="break-words text-charcoal">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Existing / Completed chauffeur jobs — one line each (account · date · time span), with Edit Details, Edit Charges and ▾ details. */
function ChauffeurJobList({ view, onEdit, message, filters }: { view: 'existing' | 'completed'; onEdit: (job: ChauffeurJob) => void; message?: string; filters: JobListFilters }) {
  const [chargesId, setChargesId] = useState<string | null>(null);
  const jobs = useQuery<{ data: ChauffeurJob[] }>({ queryKey: QUERY_KEY, queryFn: async () => readJson(await fetch('/api/chauffeur-jobs')) });
  // The Limousine accounts — to re-link an edited job's saved account by id.
  const accounts = useQuery<{ data: CustomerAccount[] }>({ queryKey: ['limousine-accounts'], queryFn: async () => readJson(await fetch('/api/limousine/accounts')) });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggleDetails = (id: string) => setExpanded((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const companyById = new Map((accounts.data?.data ?? []).map((a) => [a.id, a.company_name]));
  const now = new Date();
  const inView = (jobs.data?.data ?? []).filter((j) => (chauffeurJobStatus(j, now) === 'COMPLETED') === (view === 'completed'));
  const byId = new Map(inView.map((j) => [j.id, j]));
  // As a Limousine JobRow, so Search / Status / Sort by behave the same on both.
  const rows: JobRow[] = inView.map((j) => ({
    id: j.id,
    // The company only, as on Limousine — the live account's, else from the saved "Person (Company)".
    company: companyById.get(j.accountId) || companyOfCustomerName(j.accountName),
    date: j.jobDate, time: j.startTime, dropoffTime: j.endTime, dropoffDate: chauffeurEndDate(j.jobDate, j.startTime, j.endTime),
    createdAt: j.createdAt, assigned: chauffeurJobStatus(j, now) === 'ASSIGNED',
  }));
  const shown = sortJobRows(rows.filter((r) => jobRowMatches(r, filters.search) && (view === 'completed' || jobRowStatusMatches(r, filters.status))), filters.sort);

  if (jobs.isLoading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading chauffeur jobs...</p>;
  if (jobs.isError) return <EmptyState bare tone="error" title="Could not load chauffeur jobs" description={jobs.error.message} />;

  return (
    <>
      {message && <p role="status" className="px-5 pt-3 text-xs text-emerald-700">{message}</p>}
      {inView.length === 0 ? (
        <EmptyState bare title={view === 'completed' ? 'No completed chauffeur jobs' : 'No chauffeur jobs yet'} description={view === 'completed' ? 'Completed chauffeur jobs will appear here.' : 'New chauffeur jobs appear here after they are created.'} />
      ) : shown.length === 0 ? (
        <EmptyState bare title="No matching jobs" description="Try a different company, date or time." />
      ) : (
        <ul className="divide-y divide-neutral-100">
          {shown.map((r) => {
            const j = byId.get(r.id)!;
            const status = chauffeurJobStatus(j, now);
            const chargesOpen = chargesId === j.id;
            const open = expanded.has(j.id);
            const detailsId = `cj-job-details-${j.id}`;
            const company = r.company || '—';
            return (
              <li key={j.id} className="px-5 py-2.5">
                <div className="flex items-center gap-3">
                  <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-charcoal">{company}</span><span className="text-neutral-500"> · {formatJobDate(j.jobDate)} · {spanOf(j)}</span></p>
                  <StatusBadge status={STATUS_LABEL[status]} tone={STATUS_TONE[status]} size="sm" />
                  <Button type="button" variant="outline" size="sm" onClick={() => onEdit(j)}>Edit Details</Button>
                  <Button type="button" variant={chargesOpen ? 'primary' : 'outline'} size="sm" aria-expanded={chargesOpen} onClick={() => setChargesId(chargesOpen ? null : j.id)}>Edit Charges</Button>
                  <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for ${company}`} title={open ? 'Hide details' : 'Show details'} onClick={() => toggleDetails(j.id)} className="interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-charcoal hover:text-charcoal">
                    <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
                  </button>
                </div>
                {open && <ChauffeurJobDetails job={j} id={detailsId} />}
                {chargesOpen && (
                  <JobChargesPanel jobId={j.id} fare={null} chargesUrl={`/api/chauffeur-jobs/${j.id}/charges`}
                    chauffeur={{ input: chauffeurFareInput(j), enteringMalaysia: j.enteringMalaysia }} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

const TITLES: Record<ChauffeurJobsView, string> = { new: 'New Chauffeur Job', edit: 'Edit Chauffeur Job', existing: 'Existing jobs', completed: 'Completed jobs' };

/** One Chauffeur panel. The edit job is held by the page (as on Limousine), so an
 *  open edit survives switching tabs: lists call onEdit, the 'edit' view gets
 *  editing + onDone. */
export default function ChauffeurJobsTab({ view, onCreateAccount, linkAccount, editing, editingAccount, onEdit, onDone, message, filters, onFiltersChange }: {
  view: ChauffeurJobsView; onCreateAccount: (companyName: string) => void; linkAccount?: CustomerAccount | null;
  editing?: ChauffeurJob; editingAccount?: CustomerAccount | null; onEdit?: (job: ChauffeurJob) => void; onDone?: (message: string) => void; message?: string;
  /** Lists only — Search / Status / Sort by, held by the page so they survive tab switches. */
  filters?: JobListFilters; onFiltersChange?: (next: JobListFilters) => void;
}) {
  const headingId = `cj-${view}-heading`;
  const isList = view === 'existing' || view === 'completed';
  const body = view === 'new' ? <div className="p-5"><ChauffeurJobForm onCreateAccount={onCreateAccount} linkAccount={linkAccount} /></div>
    : view === 'edit' ? (editing && <div className="p-5"><ChauffeurJobForm editing={editing} editingAccount={editingAccount} onDone={onDone} onCreateAccount={onCreateAccount} linkAccount={linkAccount} /></div>)
    : <ChauffeurJobList view={view} onEdit={(j) => onEdit?.(j)} message={message} filters={filters ?? DEFAULT_JOB_LIST_FILTERS} />;
  return (
    <section className="card overflow-hidden p-0" aria-labelledby={headingId}>
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Chauffeur</p>
        <h2 id={headingId} className="mt-1 text-lg font-semibold text-charcoal">{TITLES[view]}</h2>
        {view === 'new' && <p className="mt-1 text-sm text-neutral-500">A chauffeur service on its own — no vehicle. Charged from Rates → Chauffeur (minimum 8 hours).</p>}
        {isList && filters && onFiltersChange && <JobListControls idPrefix={`cj-${view}`} value={filters} onChange={onFiltersChange} showStatus={view === 'existing'} />}
      </div>
      {body}
    </section>
  );
}
