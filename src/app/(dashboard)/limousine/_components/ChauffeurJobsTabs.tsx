'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { formatJobDate } from '@/lib/limousineTrip';
import { chauffeurEndDate, chauffeurFareInput, chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';
import { companyOfCustomerName, filterJobRows, type JobRow } from '../_lib/jobList';
import JobListControls, { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './JobListControls';
import type { CustomerAccount } from './CustomerAccountField';
import { CHAUFFEUR_STATUS_LABEL, fetchChauffeurJobs } from '../_lib/chauffeurJobsApi';
import { CHAUFFEUR_JOBS_QUERY_KEY } from '../_lib/queryKeys';
import { chauffeurSpanOf } from '../_lib/chauffeurJobForm';
import JobChargesPanel from './JobChargesPanel';
import { invoiceKey, invoiceStageOf } from '../_lib/mxInvoices';
import JobInvoiceButton, { useMxInvoices } from './JobInvoiceButton';
import JobStatusPill from './JobStatusPill';
import JobInvoicePanel from './JobInvoicePanel';
import ChauffeurJobForm from './ChauffeurJobForm';
import CostComparisonList from './CostComparisonList';
import { useChauffeurCosts } from './useChauffeurCosts';
import { CHARGE_TYPE_LABEL, totalCents, type ChargeLine } from '@/lib/limousineCharges';
import { compareCosts, type CostLine } from '@/lib/limousineCostComparison';
import { jobStatusKind } from '../_lib/statusStyle';

/** Limousine page → Chauffeur section: + New Chauffeur Job, Jobs (open and
 *  Completed together). A chauffeur service on its own (no vehicle); its charges
 *  come from Rates → Chauffeur. */
export type ChauffeurJobsView = 'new' | 'edit' | 'existing';

const QUERY_KEY = CHAUFFEUR_JOBS_QUERY_KEY;

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

const costLines = (lines: readonly ChargeLine[]): CostLine[] =>
  lines.map((line) => ({ chargeType: line.chargeType, description: line.description || CHARGE_TYPE_LABEL[line.chargeType], cents: totalCents([line]) }));

/** Edit Charges on a Farm-Out chauffeur job: the charges editor, then the charges
 *  against the subcon's cost (from its Chauffeur Hourly Rates) and the margin,
 *  following the charges as they are edited. */
function FarmOutChauffeurCharges({ job: j }: { job: ChauffeurJob }) {
  const { subconCost } = useChauffeurCosts({ input: chauffeurFareInput(j), accountId: j.accountId, enteringMalaysia: j.enteringMalaysia }, j.subconId || null);
  return (
    <JobChargesPanel jobId={j.id} fare={null} chargesUrl={`/api/chauffeur-jobs/${j.id}/charges`}
      chauffeur={{ input: chauffeurFareInput(j), enteringMalaysia: j.enteringMalaysia, accountId: j.accountId }}
      trailing={(liveLines) => (
        <section aria-label="Subcon cost" className="mt-2 rounded-lg border border-[var(--color-warm-border)] p-3 text-sm">
          <h3 className="mb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">Charges vs subcon cost — {j.subconName || 'no subcon'}</h3>
          {!j.subconId ? <p className="text-xs text-neutral-500">Pick a Sub-Con in Edit Details to see the margin.</p>
            : !subconCost || !liveLines ? <p className="text-xs text-neutral-500">Pricing...</p>
            : !subconCost.ok ? <p className="text-xs text-[var(--status-warning-fg)]">{subconCost.error}</p>
            : <CostComparisonList comparison={compareCosts(costLines(liveLines), subconCost.lines)} subconName={j.subconName} />}
        </section>
      )} />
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
          <dd className="break-words text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Chauffeur jobs, open and Completed together — one line each (account · date · time span), with Edit Details, Edit Charges and ▾ details. */
function ChauffeurJobList({ onEdit, message, filters, focus }: { onEdit: (job: ChauffeurJob) => void; message?: string; filters: JobListFilters; focus?: { id: string } | null }) {
  const [chargesId, setChargesId] = useState<string | null>(null);
  // The row whose Maximo invoice panel is open (one at a time).
  const [invoiceJobId, setInvoiceJobId] = useState<string | null>(null);
  const jobs = useQuery<{ data: ChauffeurJob[] }>({ queryKey: QUERY_KEY, queryFn: fetchChauffeurJobs });
  // The Limousine accounts — to re-link an edited job's saved account by id.
  const accounts = useQuery<{ data: CustomerAccount[] }>({ queryKey: ['limousine-accounts'], queryFn: async () => readJson(await fetch('/api/limousine/accounts')) });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  // Each job's Maximo invoice — the status pill and Status filter read its stage (shared with the rows' Invoice buttons).
  const invoices = useMxInvoices();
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
    invoice: invoiceStageOf(invoices.get(invoiceKey('CHAUFFEUR', j.id))),
  }));
  const shown = filterJobRows(rows, filters, now);

  if (jobs.isLoading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading chauffeur jobs...</p>;
  if (jobs.isError) return <EmptyState bare tone="error" title="Could not load chauffeur jobs" description={jobs.error.message} />;

  return (
    <>
      {message && <p role="status" className="px-5 pt-3 text-xs text-[var(--status-success-fg)]">{message}</p>}
      {inView.length === 0 ? (
        <EmptyState bare title="No chauffeur jobs yet" description="New chauffeur jobs appear here after they are created." />
      ) : shown.length === 0 ? (
        <EmptyState bare title="No matching jobs" description="Try a different time range, status, company or job ID." />
      ) : (
        <ul className="divide-y divide-neutral-100">
          {shown.map((r) => {
            const j = byId.get(r.id)!;
            const status = chauffeurJobStatus(j, now);
            const kind = jobStatusKind(status, j.jobType === 'OUTSOURCE');
            const chargesOpen = chargesId === j.id;
            const open = expanded.has(j.id);
            const detailsId = `cj-job-details-${j.id}`;
            const invoiceOpen = invoiceJobId === j.id;
            const invoicePanelId = `cj-job-invoice-${j.id}`;
            const company = r.company || '—';
            return (
              <li key={j.id} className="px-5 py-2.5">
                <div className="flex items-center gap-3">
                  <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-ink">{company}</span><span className="text-neutral-500"> · #{j.jobCode} · {formatJobDate(j.jobDate)} · {chauffeurSpanOf(j)}</span></p>
                  {/* Assigned splits into In-House and Farm-Out, and Completed moves on with the invoice, as on Limousine. */}
                  <JobStatusPill kind={kind} label={kind === 'FARM_OUT' ? 'Farm-Out Assigned' : CHAUFFEUR_STATUS_LABEL[status]} invoice={r.invoice} />
                  <Button type="button" variant="outline" size="sm" onClick={() => onEdit(j)}>Edit Details</Button>
                  <Button type="button" variant={chargesOpen ? 'primary' : 'outline'} size="sm" aria-expanded={chargesOpen} onClick={() => setChargesId(chargesOpen ? null : j.id)}>Edit Charges</Button>
                  <JobInvoiceButton kind="CHAUFFEUR" jobId={j.id} completed={status === 'COMPLETED'} open={invoiceOpen} controls={invoicePanelId} onToggle={() => setInvoiceJobId(invoiceOpen ? null : j.id)} />
                  <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for ${company}`} title={open ? 'Hide details' : 'Show details'} onClick={() => toggleDetails(j.id)} className="interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:border-ink hover:text-ink">
                    <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
                  </button>
                </div>
                {open && <ChauffeurJobDetails job={j} id={detailsId} />}
                {chargesOpen && j.jobType === 'OUTSOURCE' && <FarmOutChauffeurCharges job={j} />}
                {chargesOpen && j.jobType !== 'OUTSOURCE' && (
                  <JobChargesPanel jobId={j.id} fare={null} chargesUrl={`/api/chauffeur-jobs/${j.id}/charges`}
                    chauffeur={{ input: chauffeurFareInput(j), enteringMalaysia: j.enteringMalaysia, accountId: j.accountId }} />
                )}
                {invoiceOpen && <JobInvoicePanel kind="CHAUFFEUR" jobId={j.id} id={invoicePanelId} />}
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
        <h2 id={headingId} className="mt-1 text-lg font-semibold text-ink">{TITLES[view]}</h2>
        {view === 'new' && <p className="mt-1 text-sm text-neutral-500">A chauffeur service on its own — no vehicle. Charged from Rates → Chauffeur (minimum 8 hours).</p>}
        {isList && filters && onFiltersChange && <JobListControls idPrefix={`cj-${view}`} value={filters} onChange={onFiltersChange} invoiceStages />}
      </div>
      {body}
    </section>
  );
}
