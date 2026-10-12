'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import CaseSection from '@/components/ui/case/CaseSection';
import CaseHistory from '@/components/ui/case/CaseHistory';
import type { CaseField } from '@/components/ui/case/caseFields';
import { fromRunnerEvents, mergeHistory } from '@/components/ui/case/historyEvents';
import CompletedJobPhotos from './CompletedJobPhotos';
import CompletedJobExpenses from './CompletedJobExpenses';
import { fmtDate, fmtDateTime } from '@/lib/format/date';
import { DASH, eventLabel, moneyOrDash, slotLabel } from './completedJobDetail.format';
import type { DetailData, JobDetail, ReportSnapshot, Submission } from './completedJobDetail.types';

const badge = (status: string | null) => (status ? <StatusBadge status={status} size="sm" /> : null);
const money = (n: number | null | undefined) => (n != null ? moneyOrDash(n) : null);

function CompletionSection({ data, job }: { data: DetailData; job: JobDetail }) {
  return (
    <section aria-label="Completion" className="rounded-lg border border-[var(--status-success-bg)] bg-[var(--status-success-bg)]/40 px-4 py-3">
      <p className="text-xs font-medium text-[var(--status-success-fg)]">Completed by</p>
      <p className="mt-0.5 text-base font-semibold text-charcoal">{data.completedBy ?? data.runnerName ?? job.pickUpBy ?? DASH}</p>
      <p className="mt-1 text-xs text-neutral-600">{fmtDateTime(data.completedAt, DASH)}</p>
    </section>
  );
}

/** VEP numbers + fuel types as filed on the mobile form, for both plates. */
function reportFields(report: ReportSnapshot | null | undefined): CaseField[] {
  if (!report) return [];
  return [
    { key: 'vepNumber', label: 'VEP no.', value: report.vepNumber },
    { key: 'fuelType', value: report.fuelType },
    { key: 'replacementVehicle', label: 'Replacement', value: report.replacementVehicle },
    { key: 'replacementVepNumber', label: 'Repl. VEP no.', value: report.replacementVehicle ? report.replacementVepNumber : null },
    { key: 'replacementFuelType', label: 'Repl. fuel type', value: report.replacementVehicle ? report.replacementFuelType : null },
  ];
}

function jobFields(job: JobDetail, report: ReportSnapshot | null | undefined): CaseField[] {
  return [
    { key: 'vehicleNumber', label: 'Vehicle', value: job.vehicleNumber },
    { key: 'vehicleModel', label: 'Model', value: job.vehicleModel },
    ...reportFields(report),
    { key: 'jobType', value: job.jobType },
    { key: 'timeSlot', value: job.timeSlot ? slotLabel(job.timeSlot) : null },
    { key: 'jobDate', label: 'Job date', value: fmtDate(job.jobDate) },
    { key: 'detailId', label: 'Detail no.', value: job.detailId },
    { key: 'status', value: badge(job.status) },
    { key: 'runnerStatus', label: 'CCR/SRT status', value: badge(job.runnerStatus) },
    { key: 'jobScope', value: job.jobScope, wide: true },
    { key: 'actionTaken', value: job.actionTaken, wide: true },
    { key: 'remarks', value: job.remarks, wide: true },
  ];
}

function customerFields(job: JobDetail): CaseField[] {
  return [
    { key: 'company', value: job.company },
    { key: 'username', label: 'Customer name', value: job.username },
    { key: 'contactNumber', label: 'Customer contact', value: job.contactNumber },
    { key: 'jobPic', value: job.jobPic },
    { key: 'address', value: job.address, wide: true },
  ];
}

function claimFields(s: Submission): CaseField[] {
  return [
    { key: 'ccrEmail', label: 'CCR email', value: s.ccrEmail },
    { key: 'numDetails', label: 'No. of details', value: s.numDetails != null ? String(s.numDetails) : null },
    { key: 'majorClaimTier', label: 'Major tier', value: s.majorClaimTier },
    { key: 'majorClaimAmount', label: 'Major amount', value: money(s.majorClaimAmount) },
    { key: 'tripAllowanceTotal', label: 'Trip allowance', value: money(s.tripAllowanceTotal) },
    { key: 'approvalStatus', value: badge(s.approvalStatus) },
    { key: 'approvedByName', label: 'Approved by', value: s.approvedByName },
    { key: 'submittedAt', label: 'Submitted', value: fmtDateTime(s.submittedAt) },
  ];
}

/** Completion → Job → Customer → Attachments → Claim (when submitted) → Expenses → History. Read-only: the job is closed. */
export default function CompletedJobDetailSections({ data, job }: { data: DetailData; job: JobDetail }) {
  return (
    <>
      {/* Who completed it is the headline. */}
      <CompletionSection data={data} job={job} />
      <CaseSection title="Job" fields={jobFields(job, data.report)} />
      <CaseSection title="Customer" fields={customerFields(job)} />
      <CompletedJobPhotos jobId={job.id} vehicleNumber={job.vehicleNumber} attachments={data.attachments} />
      {data.submission && <CaseSection title="Claim" fields={claimFields(data.submission)} />}
      {data.report && data.report.expenses.length > 0 && (
        <CaseSection title="Vehicle expenses">
          <CompletedJobExpenses rows={data.report.expenses} />
        </CaseSection>
      )}
      <CaseHistory
        title="History"
        events={mergeHistory(fromRunnerEvents(data.events, eventLabel))}
        emptyText="No runner check-in history recorded."
      />
    </>
  );
}
