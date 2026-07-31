'use client';

import { useQuery } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatCurrency } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * Read-only detail modal for a completed job. Mirrors the Command Center field
 * set (Job / Customer), shows the claim submission, and a newest-first runner
 * check-in / completion timeline. No edit controls — view + Close only.
 * -------------------------------------------------------------------------- */

interface JobDetail {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  username: string | null;
  contactNumber: string | null;
  userEmail: string | null;
  address: string | null;
  jobPic: string | null;
  jobScope: string | null;
  jobType: string | null;
  timeSlot: string | null;
  jobDate: string | null;
  jobTime: string | null;
  dateOfActualDetail: string | null;
  detailId: string | null;
  remarks: string | null;
  status: string | null;
  runnerStatus: string | null;
  taskStatus: string | null;
  pickUpBy: string | null;
}

interface Submission {
  ccrEmail: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number | null;
  tripAllowanceTotal: number | null;
  approvalStatus: string | null;
  submittedAt: string | null;
  approvedByName: string | null;
  approvedByEmail: string | null;
}

interface TimelineEvent {
  type: string;
  status: string | null;
  remarks: string | null;
  runnerName: string | null;
  createdAt: string | null;
}

interface DetailData {
  source: string;
  completedAt: string | null;
  job: JobDetail;
  submission: Submission | null;
  /** Actual completer stamped at completion (web user or mobile CCR/SRT). */
  completedBy?: string | null;
  runnerName: string | null;
  events: TimelineEvent[];
}

interface DetailResponse {
  success: boolean;
  data?: DetailData;
  error?: string;
}

interface Props {
  jobId: string | null;
  onClose: () => void;
}

const SLOT_LABEL: Record<string, string> = {
  '0930': '0930 – 1000',
  '1130': '1130 – 1200',
  '1330': '1330 – 1400',
  RETURNS: 'Returns',
  WAITLIST: 'Wait List',
};

function fmtDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

function fmtDateTime(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

const EVENT_LABEL: Record<string, string> = {
  VIEWED: 'Link opened',
  VERIFIED: 'Checked in (PIN verified)',
  STATUS_CHANGE: 'Status update',
  NOTE: 'Note added',
  REVOKED: 'Link revoked',
  MOBILE_DISPATCHED: 'Dispatched to mobile',
  MOBILE_ACK: 'CCR opened the job',
  REPORT_SUBMITTED: 'Detailing report submitted',
  MOBILE_COMPLETED: 'Job completed',
  MOBILE_CANCELLED: 'Mobile dispatch cancelled',
};

function eventLabel(ev: TimelineEvent): string {
  if (ev.type === 'STATUS_CHANGE' && ev.status) {
    return `Status → ${ev.status.replace(/_/g, ' ')}`;
  }
  return EVENT_LABEL[ev.type] ?? ev.type.replace(/_/g, ' ').toLowerCase();
}

export default function CompletedJobDetailModal({ jobId, onClose }: Props) {
  const {
    data: queryData,
    isLoading,
    isError,
    refetch,
  } = useQuery<DetailResponse>({
    queryKey: ['completed-detail', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/completed/${jobId}`);
      if (!res.ok) throw new Error('Failed to load job detail');
      return res.json();
    },
    enabled: jobId !== null,
    staleTime: 30_000,
  });

  const data = queryData?.success ? queryData.data : undefined;
  const job = data?.job;

  const header = (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-eyebrow text-neutral-400">
        Completed Job
      </p>
      <h2 className="font-display text-lg font-bold tracking-tight text-charcoal">
        {job?.vehicleNumber ?? 'Job detail'}
        {data?.source === 'RECOVERY' && (
          <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 align-middle">
            Recovery
          </span>
        )}
      </h2>
      {job?.vehicleModel && <p className="text-xs text-neutral-500">{job.vehicleModel}</p>}
    </div>
  );

  return (
    <Dialog
      isOpen={jobId !== null}
      onClose={onClose}
      variant="drawer-right"
      size="lg"
      ariaLabel="Completed job detail"
      header={header}
    >
      <div className="px-6 py-5 space-y-6">
        {isLoading ? (
          <LoadingState />
        ) : isError || (queryData && !queryData.success) ? (
          <ErrorState
            message={queryData?.error ?? 'Could not load job detail.'}
            onRetry={() => refetch()}
          />
        ) : data && job ? (
          <>
            {/* History first — who completed it is the headline. */}
            <Section title="Completion">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-label text-emerald-700">
                  Completed by
                </p>
                <p className="mt-0.5 font-display text-base font-bold text-charcoal">
                  {data.completedBy ?? data.runnerName ?? job.pickUpBy ?? '—'}
                </p>
                <p className="mt-1 text-xs text-neutral-600">
                  {fmtDateTime(data.completedAt)}
                </p>
              </div>
            </Section>

            <Section title="Job">
              <Grid>
                <Field label="Vehicle">{job.vehicleNumber ?? '—'}</Field>
                <Field label="Model">{job.vehicleModel ?? '—'}</Field>
                <Field label="Job Type">{job.jobType ?? '—'}</Field>
                <Field label="Time Slot">
                  {job.timeSlot ? SLOT_LABEL[job.timeSlot] ?? job.timeSlot : '—'}
                </Field>
                <Field label="Job Date">{fmtDate(job.jobDate)}</Field>
                <Field label="Detail #">{job.detailId ?? '—'}</Field>
                <Field label="Status">
                  {job.status ? <StatusBadge status={job.status} size="sm" /> : '—'}
                </Field>
                <Field label="CCR/SRT Status">
                  {job.runnerStatus ? <StatusBadge status={job.runnerStatus} size="sm" /> : '—'}
                </Field>
                <Wide>
                  <Field label="Job Scope">{job.jobScope ?? '—'}</Field>
                </Wide>
                {job.remarks && (
                  <Wide>
                    <Field label="Remarks">{job.remarks}</Field>
                  </Wide>
                )}
              </Grid>
            </Section>

            <Section title="Customer">
              <Grid>
                <Field label="Company">{job.company ?? '—'}</Field>
                <Field label="Customer Name">{job.username ?? '—'}</Field>
                <Field label="Customer Contact">{job.contactNumber ?? '—'}</Field>
                <Field label="Job PIC">{job.jobPic ?? '—'}</Field>
                <Wide>
                  <Field label="Address">{job.address ?? '—'}</Field>
                </Wide>
              </Grid>
            </Section>

            {data.submission && (
              <Section title="Claim">
                <Grid>
                  <Field label="CCR Email">{data.submission.ccrEmail ?? '—'}</Field>
                  <Field label="No. of Details">{data.submission.numDetails ?? '—'}</Field>
                  <Field label="Major Tier">{data.submission.majorClaimTier ?? '—'}</Field>
                  <Field label="Major Amount">
                    {data.submission.majorClaimAmount != null
                      ? formatCurrency(data.submission.majorClaimAmount)
                      : '—'}
                  </Field>
                  <Field label="Trip Allowance">
                    {data.submission.tripAllowanceTotal != null
                      ? formatCurrency(data.submission.tripAllowanceTotal)
                      : '—'}
                  </Field>
                  <Field label="Approval Status">
                    {data.submission.approvalStatus ? (
                      <StatusBadge status={data.submission.approvalStatus} size="sm" />
                    ) : (
                      '—'
                    )}
                  </Field>
                  {data.submission.approvedByName && (
                    <Field label="Approved By">{data.submission.approvedByName}</Field>
                  )}
                  <Field label="Submitted">{fmtDateTime(data.submission.submittedAt)}</Field>
                </Grid>
              </Section>
            )}

            <Section title="History / Timeline">
              <Timeline events={data.events} />
            </Section>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 font-display text-sm font-semibold text-charcoal">{title}</h3>
      {children}
    </section>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</div>;
}

function Wide({ children }: { children: React.ReactNode }) {
  return <div className="col-span-2">{children}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="label-th text-[11px] text-neutral-400">{label}</p>
      <div className="mt-0.5 text-sm text-neutral-800 break-words">{children}</div>
    </div>
  );
}

function Timeline({ events }: { events: TimelineEvent[] }) {
  if (events.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-4 py-5 text-center text-xs italic text-neutral-400">
        No runner check-in history recorded.
      </div>
    );
  }

  // Newest-first for operator scanning.
  const sorted = events.toSorted(
    (a, b) =>
      new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime(),
  );

  return (
    <ol className="relative space-y-3 border-l border-neutral-200 pl-5">
      {sorted.map((ev) => (
        <li key={`${ev.type}-${ev.createdAt ?? 'na'}-${ev.status ?? ''}-${ev.runnerName ?? ''}`} className="relative">
          <span
            aria-hidden="true"
            className="absolute -left-[1.45rem] top-1.5 size-2 rounded-full bg-[var(--color-primary)] ring-2 ring-white"
          />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold text-charcoal">{eventLabel(ev)}</span>
          </div>
          {ev.remarks && <p className="text-xs text-neutral-500">{ev.remarks}</p>}
          <p className="font-mono text-[10px] uppercase tracking-label text-neutral-400">
            {fmtDateTime(ev.createdAt)}
          </p>
        </li>
      ))}
    </ol>
  );
}

function LoadingState() {
  return (
    <div className="flex items-center justify-center py-16">
      <span className="size-6 animate-spin rounded-full border-2 border-neutral-300 border-t-charcoal" />
      <span className="ml-3 text-sm text-neutral-500">Loading…</span>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-lg border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-4 py-3 text-sm text-[var(--color-gb-alert)]">
      {message}
      <button
        type="button"
        onClick={onRetry}
        className="interactive ml-2 rounded-sm border border-[var(--color-gb-alert)]/40 bg-white px-2 py-0.5 text-xs font-semibold text-[var(--color-gb-alert)] hover:bg-white/80"
      >
        Retry
      </button>
    </div>
  );
}
