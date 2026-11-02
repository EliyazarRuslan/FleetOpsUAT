'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import CompletedJobPhotos from './CompletedJobPhotos';
import CompletedJobExpenses from './CompletedJobExpenses';
import { DASH, eventLabel, fmtDate, fmtDateTime, moneyOrDash, orDash, slotLabel } from './completedJobDetail.format';
import type { DetailData, JobDetail, ReportSnapshot, Submission, TimelineEvent } from './completedJobDetail.types';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 font-display text-sm font-semibold text-ink">{title}</h3>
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
      <p className="label-th text-2xs text-neutral-400">{label}</p>
      <div className="mt-0.5 text-sm text-ink break-words">{children}</div>
    </div>
  );
}

/** Small status badge, or an em dash when there is no status. */
function BadgeOrDash({ status }: { status: string | null }) {
  return status ? <StatusBadge status={status} size="sm" /> : DASH;
}

function CompletionSection({ data, job }: { data: DetailData; job: JobDetail }) {
  return (
    <Section title="Completion">
      <div className="rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)]/60 px-4 py-3">
        <p className="text-2xs font-semibold uppercase tracking-label text-[var(--status-success-fg)]">
          Completed by
        </p>
        <p className="mt-0.5 font-display text-base font-bold text-ink">
          {data.completedBy ?? data.runnerName ?? job.pickUpBy ?? DASH}
        </p>
        <p className="mt-1 text-xs text-neutral-600">
          {fmtDateTime(data.completedAt)}
        </p>
      </div>
    </Section>
  );
}

/** VEP numbers + fuel types as filed on the mobile form, for both plates. */
function VehicleFiledFields({ report }: { report: ReportSnapshot }) {
  return (
    <>
      <Field label="VEP No.">{orDash(report.vepNumber)}</Field>
      <Field label="Fuel Type">{orDash(report.fuelType)}</Field>
      {report.replacementVehicle && (
        <>
          <Field label="Replacement">{report.replacementVehicle}</Field>
          <Field label="Repl. VEP No.">{orDash(report.replacementVepNumber)}</Field>
          <Field label="Repl. Fuel Type">{orDash(report.replacementFuelType)}</Field>
        </>
      )}
    </>
  );
}

function JobSection({ job, report }: { job: JobDetail; report: ReportSnapshot | null | undefined }) {
  return (
    <Section title="Job">
      <Grid>
        <Field label="Vehicle">{orDash(job.vehicleNumber)}</Field>
        <Field label="Model">{orDash(job.vehicleModel)}</Field>
        {report && <VehicleFiledFields report={report} />}
        <Field label="Job Type">{orDash(job.jobType)}</Field>
        <Field label="Time Slot">{slotLabel(job.timeSlot)}</Field>
        <Field label="Job Date">{fmtDate(job.jobDate)}</Field>
        <Field label="Detail #">{orDash(job.detailId)}</Field>
        <Field label="Status">
          <BadgeOrDash status={job.status} />
        </Field>
        <Field label="CCR/SRT Status">
          <BadgeOrDash status={job.runnerStatus} />
        </Field>
        <Wide>
          <Field label="Job Scope">{orDash(job.jobScope)}</Field>
        </Wide>
        {job.actionTaken && (
          <Wide>
            <Field label="Action Taken">{job.actionTaken}</Field>
          </Wide>
        )}
        {job.remarks && (
          <Wide>
            <Field label="Remarks">{job.remarks}</Field>
          </Wide>
        )}
      </Grid>
    </Section>
  );
}

function CustomerSection({ job }: { job: JobDetail }) {
  return (
    <Section title="Customer">
      <Grid>
        <Field label="Company">{orDash(job.company)}</Field>
        <Field label="Customer Name">{orDash(job.username)}</Field>
        <Field label="Customer Contact">{orDash(job.contactNumber)}</Field>
        <Field label="Job PIC">{orDash(job.jobPic)}</Field>
        <Wide>
          <Field label="Address">{orDash(job.address)}</Field>
        </Wide>
      </Grid>
    </Section>
  );
}

function ClaimSection({ submission }: { submission: Submission }) {
  return (
    <Section title="Claim">
      <Grid>
        <Field label="CCR Email">{orDash(submission.ccrEmail)}</Field>
        <Field label="No. of Details">{orDash(submission.numDetails)}</Field>
        <Field label="Major Tier">{orDash(submission.majorClaimTier)}</Field>
        <Field label="Major Amount">{moneyOrDash(submission.majorClaimAmount)}</Field>
        <Field label="Trip Allowance">{moneyOrDash(submission.tripAllowanceTotal)}</Field>
        <Field label="Approval Status">
          <BadgeOrDash status={submission.approvalStatus} />
        </Field>
        {submission.approvedByName && (
          <Field label="Approved By">{submission.approvedByName}</Field>
        )}
        <Field label="Submitted">{fmtDateTime(submission.submittedAt)}</Field>
      </Grid>
    </Section>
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
            className="absolute -left-[1.45rem] top-1.5 size-2 rounded-full bg-[var(--color-primary)] ring-2 ring-surface-raised"
          />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold text-ink">{eventLabel(ev)}</span>
          </div>
          {ev.remarks && <p className="text-xs text-neutral-500">{ev.remarks}</p>}
          <p className="font-mono text-3xs uppercase tracking-label text-neutral-400">
            {fmtDateTime(ev.createdAt)}
          </p>
        </li>
      ))}
    </ol>
  );
}

/** Completion → Job → Customer → Photos → Claim (when submitted) → Timeline. */
export default function CompletedJobDetailSections({ data, job }: { data: DetailData; job: JobDetail }) {
  const attachmentCount = data.attachments?.urls.length ?? 0;
  return (
    <>
      {/* History first — who completed it is the headline. */}
      <CompletionSection data={data} job={job} />

      <JobSection job={job} report={data.report} />

      <CustomerSection job={job} />

      <Section title={`Photos & Attachments${attachmentCount > 0 ? ` · ${attachmentCount}` : ''}`}>
        <CompletedJobPhotos jobId={job.id} attachments={data.attachments} />
      </Section>

      {data.submission && <ClaimSection submission={data.submission} />}

      {data.report && data.report.expenses.length > 0 && (
        <Section title="Vehicle Expenses">
          <CompletedJobExpenses rows={data.report.expenses} />
        </Section>
      )}

      <Section title="History / Timeline">
        <Timeline events={data.events} />
      </Section>
    </>
  );
}
