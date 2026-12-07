'use client';

import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import Textarea from '@/components/ui/textarea';
import { formatJobDate, formatTimeRange, hhmmToTime } from '@/lib/limousineTrip';
import {
  CHAUFFEUR_LOCATION_MAX, CHAUFFEUR_NOTES_MAX, chauffeurAssignee, chauffeurEndDate, chauffeurFareInput, chauffeurJobStatus,
  type ChauffeurJob, type ChauffeurJobStatus,
} from '@/lib/chauffeurJobs';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { companyOfCustomerName, filterJobRows, type JobRow } from '../_lib/jobList';
import JobListControls, { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './JobListControls';
import CustomerAccountField, { accountDisplayName, type CustomerAccount } from './CustomerAccountField';
import JobChargesPanel from './JobChargesPanel';
import OptionPickerField from './OptionPickerField';
import { SubconPicker } from './SubconRatesTab';
import SubconQuotes from './SubconQuotes';
import NewJobCostSummary from './NewJobCostSummary';
import CostComparisonList from './CostComparisonList';
import { useChauffeurCosts, type ChauffeurCostFacts } from './useChauffeurCosts';
import { CHARGE_TYPE_LABEL, totalCents, type ChargeLine } from '@/lib/limousineCharges';
import { compareCosts, type CostLine } from '@/lib/limousineCostComparison';

/** Limousine page → Chauffeur section: + New Chauffeur Job, Jobs (open and
 *  Completed together). A chauffeur service on its own (no vehicle); its charges
 *  come from Rates → Chauffeur. */
export type ChauffeurJobsView = 'new' | 'edit' | 'existing';

const QUERY_KEY = ['chauffeur-jobs'];
export const CHAUFFEUR_JOBS_QUERY_KEY = QUERY_KEY;
/** Every chauffeur job — shared by the list and the page's header search (same query key, one fetch). */
export const fetchChauffeurJobs = async (): Promise<{ data: ChauffeurJob[] }> => readJson(await fetch('/api/chauffeur-jobs'));
export const CHAUFFEUR_STATUS_LABEL: Record<ChauffeurJobStatus, string> = { UNASSIGNED: 'Unassigned', ASSIGNED: 'Assigned', COMPLETED: 'Completed' };
const STATUS_TONE: Record<ChauffeurJobStatus, 'warning' | 'info' | 'success'> = { UNASSIGNED: 'warning', ASSIGNED: 'info', COMPLETED: 'success' };

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

/** "0900hrs – 1700hrs", or across midnight "2200hrs – 6 Oct 2026 0200hrs". */
const spanOf = (j: Pick<ChauffeurJob, 'jobDate' | 'startTime' | 'endTime'>) =>
  formatTimeRange(j.startTime, j.endTime, { pickupDate: j.jobDate, dropoffDate: chauffeurEndDate(j.jobDate, j.startTime, j.endTime) });

type AssignmentType = ChauffeurJob['jobType'];
const ASSIGNMENT_TYPES: { value: AssignmentType; label: string }[] = [{ value: 'IN_HOUSE', label: 'In-House' }, { value: 'OUTSOURCE', label: 'Farm-Out' }];

interface FormState { accountText: string; account: CustomerAccount | null; customerName: string; customerPhone: string; jobDate: string; startTime: string; endTime: string; jobType: AssignmentType; driverName: string; subcon: LimousineSubcon | null; location: string; enteringMalaysia: boolean; notes: string }
const emptyForm: FormState = { accountText: '', account: null, customerName: '', customerPhone: '', jobDate: '', startTime: '', endTime: '', jobType: 'IN_HOUSE', driverName: '', subcon: null, location: '', enteringMalaysia: false, notes: '' };
/** Prefill from a saved job; the account is re-linked by id (null if it no longer exists). */
const formOf = (j: ChauffeurJob, account: CustomerAccount | null): FormState => ({
  accountText: account ? accountDisplayName(account) : j.accountName, account, customerName: j.customerName, customerPhone: j.customerPhone,
  jobDate: j.jobDate, startTime: j.startTime.replace(':', ''), endTime: j.endTime.replace(':', ''),
  jobType: j.jobType, driverName: j.driverName, subcon: j.subconId ? { id: j.subconId, name: j.subconName } : null, location: j.location, enteringMalaysia: j.enteringMalaysia, notes: j.notes,
});

/** The New / Edit Chauffeur Job form. */
function ChauffeurJobForm({ editing, editingAccount, onDone }: {
  editing?: ChauffeurJob; editingAccount?: CustomerAccount | null; onDone?: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(() => (editing ? formOf(editing, editingAccount ?? null) : emptyForm));
  const [message, setMessage] = useState('');
  const set = (patch: Partial<FormState>) => { setForm((f) => ({ ...f, ...patch })); setMessage(''); };

  const start = hhmmToTime(form.startTime);
  const end = hhmmToTime(form.endTime);
  const sameTime = Boolean(start && end && start === end);
  const ready = Boolean(form.account && form.jobDate && start && end && !sameTime);
  const farmOut = form.jobType === 'OUTSOURCE';
  // Priced as the form is filled: the customer charge and, for Farm-Out, every subcon's cost.
  const costFacts: ChauffeurCostFacts | null = form.account && form.jobDate && start && end && !sameTime
    ? { input: chauffeurFareInput({ jobDate: form.jobDate, startTime: start, endTime: end }), accountId: form.account.id, enteringMalaysia: form.enteringMalaysia }
    : null;
  const costs = useChauffeurCosts(costFacts, farmOut ? form.subcon?.id ?? null : null, { compareSubcons: farmOut });

  const save = useMutation({
    mutationFn: async () => readJson(await fetch(editing ? `/api/chauffeur-jobs/${editing.id}` : '/api/chauffeur-jobs', {
      method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: form.account?.id, customerName: form.customerName, customerPhone: form.customerPhone, jobDate: form.jobDate, startTime: start, endTime: end, jobType: form.jobType, driverName: form.jobType === 'IN_HOUSE' ? form.driverName : '', subconId: form.jobType === 'OUTSOURCE' ? form.subcon?.id ?? '' : '', location: form.location, enteringMalaysia: form.enteringMalaysia, notes: form.notes }),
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
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: QUERY_KEY }); onDone?.(`Chauffeur job #${editing!.jobCode} deleted.`); },
  });
  // Unassign — blank the saved driver; the job reads Unassigned until one is set again.
  const unassign = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/chauffeur-jobs/${editing!.id}/unassign`, { method: 'POST' })),
    onSuccess: async () => {
      setForm((f) => ({ ...f, driverName: '', subcon: null }));
      setMessage(`Job unassigned — ${editing?.jobType === 'OUTSOURCE' ? 'subcon' : 'driver'} cleared.`);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
  const error = save.error ?? remove.error ?? unassign.error;
  // A Completed job can still be edited — it stays Completed (no Unassign / Delete).
  const completed = Boolean(editing && chauffeurJobStatus(editing) === 'COMPLETED');

  return (
    <form className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}>
      {editing && (
        <div className="lg:col-span-2 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-end gap-3">
            <Input id="cj-job-code" className="w-48" label="Job ID" readOnly value={editing.jobCode} />
            {completed && <span className="pb-2"><StatusBadge status="Completed" tone="success" size="sm" /></span>}
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
            <Button type="button" variant="outline" onClick={() => onDone?.('')}>Back to jobs</Button>
            {!completed && <>
              <Button type="button" variant="outline" disabled={!chauffeurAssignee(editing) || unassign.isSuccess} loading={unassign.isPending}
                title={chauffeurAssignee(editing) && !unassign.isSuccess ? `Clear the ${editing.jobType === 'OUTSOURCE' ? 'subcon' : 'driver'} — the job becomes Unassigned` : 'Already unassigned'} onClick={() => unassign.mutate()}>Unassign</Button>
              <HoldToConfirmButton onConfirm={() => remove.mutate()} loading={remove.isPending} />
            </>}
          </div>
        </div>
      )}
      {/* Wide screens: the job on the left, Assignment Type + Costs on the right. */}
      <div className="grid content-start gap-3">
        <CustomerAccountField text={form.accountText} onTextChange={(t) => set({ accountText: t })} selected={form.account} onSelect={(a) => set({ account: a })} />
        {editing && !editingAccount && !form.account && <p className="text-xs text-[var(--color-warning)]">The saved account ({editing.accountName || 'none'}) was not found — select the customer account again.</p>}
        <Input id="cj-customer-name" label="Customer name" maxLength={200} autoComplete="off" value={form.customerName} onChange={(e) => set({ customerName: e.target.value })} placeholder="" />
        <Input id="cj-customer-phone" label="Customer phone No." type="tel" inputMode="tel" autoComplete="off" value={form.customerPhone} onChange={(e) => set({ customerPhone: e.target.value })} placeholder="" />
        <Input id="cj-date" label="Job date" required type="date" value={form.jobDate} onChange={(e) => set({ jobDate: e.target.value })} />
        <Input id="cj-start" label="Start time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" placeholder="HHMM" value={form.startTime}
          onChange={(e) => set({ startTime: e.target.value.replace(/\D/g, '').slice(0, 4) })}
          error={form.startTime.length === 4 && !start ? 'Use 0000–2359' : undefined} />
        <Input id="cj-end" label="End time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" placeholder="HHMM" value={form.endTime}
          onChange={(e) => set({ endTime: e.target.value.replace(/\D/g, '').slice(0, 4) })}
          error={form.endTime.length === 4 && !end ? 'Use 0000–2359' : sameTime ? 'End time must differ from the start' : undefined}
          hint={start && end && !sameTime && form.jobDate ? spanOf({ jobDate: form.jobDate, startTime: start, endTime: end }) : 'Earlier than the start = the next day'} />
        <Input id="cj-location" label="Location" maxLength={CHAUFFEUR_LOCATION_MAX} autoComplete="off" value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="Reporting location" />
      </div>
      <div className="grid content-start gap-3">
        <section aria-labelledby="cj-assignment-heading" className="grid content-start gap-3 rounded-lg border border-[var(--color-warm-border)] p-3">
          <div className="grid gap-1.5">
            <h3 id="cj-assignment-heading" className="label-th">Assignment Type</h3>
            <div role="radiogroup" aria-labelledby="cj-assignment-heading" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
              {ASSIGNMENT_TYPES.map((opt, i) => (
                <button key={opt.value} type="button" role="radio" aria-checked={form.jobType === opt.value} onClick={() => set({ jobType: opt.value })}
                  className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${form.jobType === opt.value ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {form.jobType === 'IN_HOUSE'
              ? <OptionPickerField kind="DRIVER" required={false} value={form.driverName} onChange={(v) => set({ driverName: v })} />
              : <SubconPicker label="Sub-Con" selected={form.subcon} onSelect={(subcon) => set({ subcon })} />}
            <div className="flex flex-col gap-1.5">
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
          </div>
          {farmOut && <SubconQuotes charges={costs.charges} quotes={costs.subconQuotes} selectedId={form.subcon?.id ?? null} onSelect={(subcon) => set({ subcon })}
            emptyText="Add the account, job date, start and end time to compare subcon prices." />}
        </section>
        <NewJobCostSummary charges={costs.charges} subconCost={costs.subconCost} farmOut={farmOut} subconName={form.subcon?.name ?? null}
          emptyText="Add the account, job date, start and end time to price the job." subconEmptyText="Add the job date, start and end time to price the subcon cost." />
      </div>
      <div className="lg:col-span-2"><Textarea label="Job notes" rows={3} maxLength={CHAUFFEUR_NOTES_MAX} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="" /></div>
      {!editing && (
        <div className="lg:col-span-2 flex justify-end">
          <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Creating...' : 'Create job'}</Button>
        </div>
      )}
      {(message || error) && <p role="status" className={`lg:col-span-2 text-xs ${error ? 'text-red-600' : 'text-emerald-700'}`}>{error?.message ?? message}</p>}
    </form>
  );
}

const costLines = (lines: readonly ChargeLine[]): CostLine[] =>
  lines.map((line) => ({ chargeType: line.chargeType, description: line.description || CHARGE_TYPE_LABEL[line.chargeType], cents: totalCents([line]) }));

/** Edit Charges on a Farm-Out chauffeur job: the charges editor, then the charges
 *  against the subcon's cost (from its Chauffeur Hourly Rates) and the margin,
 *  following the charges as they are edited. */
function FarmOutChauffeurCharges({ job: j }: { job: ChauffeurJob }) {
  const [liveLines, setLiveLines] = useState<ChargeLine[] | null>(null);
  const { subconCost } = useChauffeurCosts({ input: chauffeurFareInput(j), accountId: j.accountId, enteringMalaysia: j.enteringMalaysia }, j.subconId || null);
  return (
    <>
      <JobChargesPanel jobId={j.id} fare={null} chargesUrl={`/api/chauffeur-jobs/${j.id}/charges`} onLinesChange={setLiveLines}
        chauffeur={{ input: chauffeurFareInput(j), enteringMalaysia: j.enteringMalaysia, accountId: j.accountId }} />
      <section aria-label="Subcon cost" className="mt-2 rounded-lg border border-[var(--color-warm-border)] p-3 text-sm">
        <h3 className="mb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-charcoal)]">Charges vs subcon cost — {j.subconName || 'no subcon'}</h3>
        {!j.subconId ? <p className="text-xs text-neutral-500">Pick a Sub-Con in Edit Details to see the margin.</p>
          : !subconCost || !liveLines ? <p className="text-xs text-neutral-500">Pricing...</p>
          : !subconCost.ok ? <p className="text-xs text-[var(--color-warning)]">{subconCost.error}</p>
          : <CostComparisonList comparison={compareCosts(costLines(liveLines), subconCost.lines)} subconName={j.subconName} />}
      </section>
    </>
  );
}

/** The ▾ panel under a chauffeur-job row — the job's stored details (as on Limousine). */
function ChauffeurJobDetails({ job: j, id }: { job: ChauffeurJob; id: string }) {
  const details: [string, ReactNode][] = [
    ['Job ID', `#${j.jobCode}`],
    ['Customer', [j.customerName, j.customerPhone].filter(Boolean).join(' · ') || '—'],
    ['Assignment', j.jobType === 'OUTSOURCE' ? 'Farm-Out' : 'In-House'],
    j.jobType === 'OUTSOURCE' ? ['Sub-Con', j.subconName || '—'] : ['Driver', j.driverName || '—'],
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

/** Chauffeur jobs, open and Completed together — one line each (account · date · time span), with Edit Details, Edit Charges and ▾ details. */
function ChauffeurJobList({ onEdit, message, filters, focus }: { onEdit: (job: ChauffeurJob) => void; message?: string; filters: JobListFilters; focus?: { id: string } | null }) {
  const [chargesId, setChargesId] = useState<string | null>(null);
  const jobs = useQuery<{ data: ChauffeurJob[] }>({ queryKey: QUERY_KEY, queryFn: fetchChauffeurJobs });
  // The Limousine accounts — to re-link an edited job's saved account by id.
  const accounts = useQuery<{ data: CustomerAccount[] }>({ queryKey: ['limousine-accounts'], queryFn: async () => readJson(await fetch('/api/limousine/accounts')) });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  // A job opened from the header Job ID search shows its details (each search is a new object, so a repeat reopens it).
  const [shownFocus, setShownFocus] = useState<{ id: string } | null>(null);
  if (focus && focus !== shownFocus) {
    setShownFocus(focus);
    setExpanded((prev) => new Set(prev).add(focus.id));
  }
  const toggleDetails = (id: string) => setExpanded((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const companyById = new Map((accounts.data?.data ?? []).map((a) => [a.id, a.account_code ?? a.company_name]));
  const companyNameById = new Map((accounts.data?.data ?? []).map((a) => [a.id, a.company_name]));
  const now = new Date();
  const inView = jobs.data?.data ?? [];
  const byId = new Map(inView.map((j) => [j.id, j]));
  // As a Limousine JobRow, so the list filters behave the same on both.
  const rows: JobRow[] = inView.map((j) => ({
    id: j.id,
    jobCode: j.jobCode,
    // The company only, as on Limousine — the live account's, else from the saved "Person (Company)".
    company: companyById.get(j.accountId) || companyOfCustomerName(j.accountName),
    companyName: companyNameById.get(j.accountId) ?? companyOfCustomerName(j.accountName),
    date: j.jobDate, time: j.startTime, dropoffTime: j.endTime, dropoffDate: chauffeurEndDate(j.jobDate, j.startTime, j.endTime),
    createdAt: j.createdAt, assigned: chauffeurJobStatus(j, now) !== 'UNASSIGNED',
    farmOut: j.jobType === 'OUTSOURCE', completed: chauffeurJobStatus(j, now) === 'COMPLETED',
  }));
  const shown = filterJobRows(rows, filters, now);

  if (jobs.isLoading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading chauffeur jobs...</p>;
  if (jobs.isError) return <EmptyState bare tone="error" title="Could not load chauffeur jobs" description={jobs.error.message} />;

  return (
    <>
      {message && <p role="status" className="px-5 pt-3 text-xs text-emerald-700">{message}</p>}
      {inView.length === 0 ? (
        <EmptyState bare title="No chauffeur jobs yet" description="New chauffeur jobs appear here after they are created." />
      ) : shown.length === 0 ? (
        <EmptyState bare title="No matching jobs" description="Try a different time range, status, company or job ID." />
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
                  <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-charcoal">{company}</span><span className="text-neutral-500"> · #{j.jobCode} · {formatJobDate(j.jobDate)} · {spanOf(j)}</span></p>
                  {/* Assigned splits into In-House and Farm-Out, as on Limousine. */}
                  <StatusBadge status={status === 'ASSIGNED' && j.jobType === 'OUTSOURCE' ? 'Farm-Out Assigned' : CHAUFFEUR_STATUS_LABEL[status]} tone={STATUS_TONE[status]} size="sm"
                    className={status === 'ASSIGNED' ? (j.jobType === 'OUTSOURCE' ? 'limousine-status-farm-out' : 'limousine-status-assigned') : status === 'COMPLETED' ? 'limousine-status-completed' : undefined} />
                  <Button type="button" variant="outline" size="sm" onClick={() => onEdit(j)}>Edit Details</Button>
                  <Button type="button" variant={chargesOpen ? 'primary' : 'outline'} size="sm" aria-expanded={chargesOpen} onClick={() => setChargesId(chargesOpen ? null : j.id)}>Edit Charges</Button>
                  <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for ${company}`} title={open ? 'Hide details' : 'Show details'} onClick={() => toggleDetails(j.id)} className="interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-charcoal hover:text-charcoal">
                    <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
                  </button>
                </div>
                {open && <ChauffeurJobDetails job={j} id={detailsId} />}
                {chargesOpen && j.jobType === 'OUTSOURCE' && <FarmOutChauffeurCharges job={j} />}
                {chargesOpen && j.jobType !== 'OUTSOURCE' && (
                  <JobChargesPanel jobId={j.id} fare={null} chargesUrl={`/api/chauffeur-jobs/${j.id}/charges`}
                    chauffeur={{ input: chauffeurFareInput(j), enteringMalaysia: j.enteringMalaysia, accountId: j.accountId }} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

const TITLES: Record<ChauffeurJobsView, string> = { new: 'New Chauffeur Job', edit: 'Edit Chauffeur Job', existing: 'Jobs' };

/** One Chauffeur panel. The edit job is held by the page (as on Limousine), so an
 *  open edit survives switching tabs: lists call onEdit, the 'edit' view gets
 *  editing + onDone. */
export default function ChauffeurJobsTab({ view, editing, editingAccount, onEdit, onDone, message, filters, onFiltersChange, focus }: {
  view: ChauffeurJobsView;
  editing?: ChauffeurJob; editingAccount?: CustomerAccount | null; onEdit?: (job: ChauffeurJob) => void; onDone?: (message: string) => void; message?: string;
  /** Lists only — the job list filters, held by the page so they survive tab switches. */
  filters?: JobListFilters; onFiltersChange?: (next: JobListFilters) => void;
  /** Lists only — a job whose details open (from the header Job ID search). */
  focus?: { id: string } | null;
}) {
  const headingId = `cj-${view}-heading`;
  const isList = view === 'existing';
  const body = view === 'new' ? <div className="p-5"><ChauffeurJobForm /></div>
    : view === 'edit' ? (editing && <div className="p-5"><ChauffeurJobForm editing={editing} editingAccount={editingAccount} onDone={onDone} /></div>)
    : <ChauffeurJobList onEdit={(j) => onEdit?.(j)} message={message} filters={filters ?? DEFAULT_JOB_LIST_FILTERS} focus={focus} />;
  return (
    <section className="card overflow-hidden p-0" aria-labelledby={headingId}>
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Chauffeur</p>
        <h2 id={headingId} className="mt-1 text-lg font-semibold text-charcoal">{TITLES[view]}</h2>
        {view === 'new' && <p className="mt-1 text-sm text-neutral-500">A chauffeur service on its own — no vehicle. Charged from Rates → Chauffeur (minimum 8 hours).</p>}
        {isList && filters && onFiltersChange && <JobListControls idPrefix={`cj-${view}`} value={filters} onChange={onFiltersChange} />}
      </div>
      {body}
    </section>
  );
}
