'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { formatJobDate, formatTimeRange, LIMOUSINE_STATUS_LABEL, parseLimousineNotes, tripLinesOf } from '@/lib/limousineTrip';
import { bookingStatusOf, fareFactsOf, isEditableJob, jobRowsOf, type Booking, type LimousineAccount } from '../_lib/limousineBookings';
import { filterJobRows, type InvoiceStage, type JobRow } from '../_lib/jobList';
import { jobStatusKind } from '../_lib/statusStyle';
import { invoiceKey, invoiceStageOf } from '../_lib/mxInvoices';
import JobChargesPanel from './JobChargesPanel';
import JobInvoiceButton, { useMxInvoices } from './JobInvoiceButton';
import JobInvoicePanel from './JobInvoicePanel';
import JobStatusPill from './JobStatusPill';
import type { JobListFilters } from './JobListControls';
import { FarmOutJobCharges } from './JobSubconCost';
import LimousineJobDetails from './LimousineJobDetails';

export interface JobListView {
  /** Rows opened with the ▾ toggle. */
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  /** The row whose Edit Charges panel is open (one at a time). */
  chargesJobId: string | null;
  onCharges: (id: string | null) => void;
  onEdit: (item: Booking) => void;
}

function JobStatus({ item, now, invoice }: { item: Booking; now: Date; invoice?: InvoiceStage | null }) {
  const s = bookingStatusOf(item, now);
  // Assigned splits into in-house and Farm-Out, each with its own tone; Completed moves on with the invoice.
  const kind = jobStatusKind(s, parseLimousineNotes(item.notes).jobType === 'OUTSOURCE');
  return <JobStatusPill kind={kind} label={kind === 'FARM_OUT' ? 'Farm-Out Assigned' : LIMOUSINE_STATUS_LABEL[s]} invoice={invoice} />;
}

function JobRowItem({ row: r, item, now, view }: { row: JobRow; item: Booking; now: Date; view: JobListView }) {
  const open = view.expanded.has(r.id);
  const detailsId = `lj-job-details-${r.id}`;
  const chargesOpen = view.chargesJobId === r.id;
  const chargesId = `lj-job-charges-${r.id}`;
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const invoiceId = `lj-job-invoice-${r.id}`;
  const farmOut = parseLimousineNotes(item.notes).jobType === 'OUTSOURCE';
  const time = r.time ? ` · ${formatTimeRange(r.time, r.dropoffTime, { pickupDate: r.date, dropoffDate: r.dropoffDate })}` : '';
  return (
    <li className="px-5 py-2.5">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-ink">{r.company}</span><span className="text-neutral-500">{r.jobCode ? ` · #${r.jobCode}` : ''} · {formatJobDate(r.date)}{time}</span></p>
        <JobStatus item={item} now={now} invoice={r.invoice} />
        {isEditableJob(item, bookingStatusOf(item, now)) && <Button type="button" variant="outline" size="sm" onClick={() => view.onEdit(item)}>Edit Details</Button>}
        {tripLinesOf(item.notes).length > 0 && <Button type="button" variant={chargesOpen ? 'primary' : 'outline'} size="sm" aria-expanded={chargesOpen} aria-controls={chargesId} onClick={() => view.onCharges(chargesOpen ? null : r.id)}>Edit Charges</Button>}
        <JobInvoiceButton kind="LIMOUSINE" jobId={r.id} completed={Boolean(r.completed)} open={invoiceOpen} controls={invoiceId} onToggle={() => setInvoiceOpen((was) => !was)} />
        <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for ${r.company}`} title={open ? 'Hide details' : 'Show details'} onClick={() => view.onToggle(r.id)} className="interactive touch-hit inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:border-ink hover:text-ink">
          <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
      {open && <LimousineJobDetails item={item} id={detailsId} />}
      {chargesOpen && <div id={chargesId}>{farmOut
        ? <FarmOutJobCharges jobId={r.id} fare={fareFactsOf(item)} />
        : <JobChargesPanel jobId={r.id} fare={fareFactsOf(item)} />}</div>}
      {invoiceOpen && <JobInvoicePanel kind="LIMOUSINE" jobId={r.id} id={invoiceId} />}
    </li>
  );
}

/** Jobs, open and Completed together — one line each (company · date · time), searched, filtered and sorted. */
export default function LimousineJobList({ items, accounts, filters, loading, error, now, view }: {
  items: Booking[];
  accounts: ReadonlyMap<string, LimousineAccount>;
  filters: JobListFilters;
  loading: boolean;
  error: boolean;
  now: Date;
  view: JobListView;
}) {
  const invoices = useMxInvoices();
  if (loading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading jobs...</p>;
  if (error) return <EmptyState bare tone="error" title="Could not load jobs" description="The jobs service is unavailable." />;
  if (items.length === 0) return <EmptyState bare title="No limousine jobs yet" description="New jobs will appear here after they are created." />;
  const byId = new Map(items.map((item) => [item.id, item]));
  // Each row's Maximo invoice stage — the status pill and Status filter read it.
  const rows = jobRowsOf(items, accounts, now).map((r) => ({ ...r, invoice: invoiceStageOf(invoices.get(invoiceKey('LIMOUSINE', r.id))) }));
  const shown = filterJobRows(rows, filters, now);
  if (shown.length === 0) return <EmptyState bare title="No matching jobs" description="Try a different time range, status, company or job ID." />;
  return (
    <ul className="divide-y divide-neutral-100">
      {shown.map((r) => {
        const item = byId.get(r.id);
        return item ? <JobRowItem key={r.id} row={r} item={item} now={now} view={view} /> : null;
      })}
    </ul>
  );
}
