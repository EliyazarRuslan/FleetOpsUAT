'use client';

import Button from '@/components/ui/Button';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import AttachmentGrid from '@/components/command-center/AttachmentGrid';
import JobJourneyTimeline from '@/app/(dashboard)/command-center/_components/JobJourneyTimeline';
import ClaimAllowanceCard from '@/app/(dashboard)/command-center/_components/ClaimAllowanceCard';
import { photoCaptionMap, withChecklistCaptions } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { fmtDate } from '@/lib/format/date';
import { statusLabel } from '@/lib/status/statusTone';
import { replacementLabel } from '../_lib/format';
import type { CompletedRecovery } from '../_lib/types';

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value || !value.trim()) return null;
  return (
    <div className="min-w-0">
      <p className="label-th">{label}</p>
      <p className="break-words text-sm text-neutral-700">{value}</p>
    </div>
  );
}

function Panel({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
      <div className="border-b border-[var(--color-warm-border)] bg-neutral-50 px-4 py-2">
        <h4 className="text-sm font-semibold text-charcoal">{title}</h4>
      </div>
      <div className="px-4 py-3">{children}</div>
    </div>
  );
}

function DetailFields({ row: r }: { row: CompletedRecovery }) {
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
      <Field label="Job date" value={r.job_date ? fmtDate(r.job_date) : null} />
      <Field label="Job time" value={r.job_time} />
      <Field label="Job PIC" value={r.job_pic} />
      <Field label="Company" value={r.company} />
      <Field label="Attended by" value={r.attended_by} />
      <Field label="Customer name (driver)" value={r.username} />
      <Field label="Contact number" value={r.contact_number} />
      <Field label="User email" value={r.user_email} />
      <Field label="Address" value={r.address ?? r.case_location} />
      <Field label="Return by" value={r.ret_by} />
      <Field label="Replacement" value={replacementLabel(r)} />
      <Field label="Replacement location" value={r.rpl_veh_location} />
      <Field label="Back to back" value={r.back_to_back} />
      <Field label="Field recovery" value={r.recovery_status ? statusLabel(r.recovery_status) : null} />
      <Field label="Incident" value={r.case_summary} />
      <Field label="Action taken" value={r.action_taken} />
      <Field label="Remarks" value={r.remarks} />
      <Field label="Replacement remarks" value={r.veh_repl_remarks} />
    </div>
  );
}

/**
 * Everything the live Command Center card showed, kept reviewable after the
 * job leaves the board: fields, photo trail, SRT progress, claims, journey.
 */
export default function ExpandedDetail({
  row: r,
  onReopen,
  reopening,
}: {
  row: CompletedRecovery;
  onReopen: () => void;
  reopening: boolean;
}) {
  return (
    <div className="space-y-3 pt-2">
      <DetailFields row={r} />

      {r.photo_urls.length > 0 && (
        <Panel title={`Attachments · ${r.photo_urls.length}`}>
          <AttachmentGrid
            urls={r.photo_urls}
            captions={withChecklistCaptions(photoCaptionMap(r.workshop_scopes), r.checklist_photos)}
          />
        </Panel>
      )}

      <Panel
        title={
          <>
            CCR/SRT progress
            {r.detail_id && <span className="ml-2 font-normal tabular-nums text-neutral-500">· {r.detail_id}</span>}
          </>
        }
      >
        <ScopeProgress jobId={r.id} workshopScopes={r.workshop_scopes} />
      </Panel>

      <ClaimAllowanceCard jobId={r.id} jobLabel={r.detail_id ?? undefined} className="bg-white" />

      <Panel title="Job journey">
        <JobJourneyTimeline jobId={r.id} />
      </Panel>

      <div className="flex justify-end">
        <Button size="sm" variant="command" onClick={onReopen} disabled={reopening}>
          {reopening ? 'Reopening…' : 'Reopen job'}
        </Button>
      </div>
    </div>
  );
}
