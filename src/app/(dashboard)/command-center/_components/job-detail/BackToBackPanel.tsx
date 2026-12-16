'use client';

import { fmtDateTime } from '@/lib/format/date';
import { useState } from 'react';
import { toast } from '@/components/ui/Toast';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import RecordSection from '@/components/ui/record/RecordSection';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { backToBackReasonLine } from '@/lib/backToBack/reasons';
import { B_JOB_CLOSED_FLAG, BACK_TO_BACK_STATUS_LABELS, type BackToBackOfficeRow } from '@/lib/backToBack/office';
import { useBackToBackAction, useJobBackToBack, type BackToBackAction } from '../../_lib/useBackToBack';

const STATUS_TONE: Record<BackToBackOfficeRow['status'], StatusTone> = { OPEN: 'warning', CLOSED: 'success', UNDONE: 'muted' };

const SAFE_PHOTO = /^\/uploads\/[A-Za-z0-9/_.-]+$/;

const daysLabel = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * Back-To-Back on a job's detail (the source job that handed R back, and the
 * B job it created): vehicles R / A / B, why, who and when, days pending,
 * and — while OPEN — the office actions, each shown only with its permission.
 * Renders nothing for a job with no Back-To-Back.
 */
export default function BackToBackPanel({ jobId }: { jobId: string }) {
  const { data } = useJobBackToBack(jobId);
  const { canDo } = useModulePermissions('detailing');
  const rows = data ?? [];
  if (rows.length === 0) return null;
  return (
    <RecordSection title="Back-To-Back">
      <div className="space-y-4">
        {rows.map((row) => (
          <BackToBackRowView
            key={row.id}
            row={row}
            jobId={jobId}
            canClose={canDo('back-to-back-close')}
            canUndo={canDo('back-to-back-undo')}
          />
        ))}
      </div>
    </RecordSection>
  );
}

interface RowProps {
  row: BackToBackOfficeRow;
  jobId: string;
  canClose: boolean;
  canUndo: boolean;
}

function BackToBackRowView({ row, jobId, canClose, canUndo }: RowProps) {
  const isSource = row.sourceJobId === jobId;
  return (
    <article aria-label={`Back-To-Back ${row.customerVehicle} to ${row.actualVehicle}`} className="space-y-3">
      <header className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={STATUS_TONE[row.status]}>{BACK_TO_BACK_STATUS_LABELS[row.status]}</StatusBadge>
        {row.bJobClosed && <StatusBadge tone="danger">{B_JOB_CLOSED_FLAG}</StatusBadge>}
        <span className="text-sm text-neutral-600">
          {isSource ? `This job handed back ${row.customerVehicle}.` : `This job is for ${row.actualVehicle}, collected instead.`}
        </span>
      </header>
      <RowFields row={row} />
      {row.status === 'OPEN' && <RowActions row={row} canClose={canClose} canUndo={canUndo} />}
    </article>
  );
}

function safePhoto(url: string | null): string | null {
  return url && SAFE_PHOTO.test(url) && !url.includes('..') ? url : null;
}

/** Who/when/why of the row; the outcome line once it is closed or undone. */
function RowFields({ row }: { row: BackToBackOfficeRow }) {
  const photo = safePhoto(row.photoUrl);
  return (
    <RecordFieldGrid>
      <RecordField label="Customer car handed back (R)" value={row.customerVehicle} kind="mono" />
      <RecordField label="Replacement owed (A)" value={row.plannedVehicle} kind="mono" />
      <RecordField label="Collected instead (B)" value={row.actualVehicle} kind="mono" />
      <RecordField label="Company" value={row.company} />
      <RecordField label="Reason" value={backToBackReasonLine(row.reason, row.reasonText)} />
      <RecordField label="Days pending" value={daysLabel(row.daysPending)} />
      <RecordField label="By" value={`${row.createdByName} · ${fmtDateTime(row.createdAt)}`} />
      <RecordField label="Photo">
        {photo
          ? <a href={photo} target="_blank" rel="noopener noreferrer" className="dashboard-touch touch-link interactive text-sm font-medium text-ink underline underline-offset-2">View photo</a>
          : <span className="text-sm text-neutral-500">No photo</span>}
      </RecordField>
      <RecordField label="Remark" value={row.remark} kind="multiline" span="full" hideWhenMissing />
      <RecordField label={OUTCOME_LABEL[row.status]} value={outcomeLine(row)} span="full" hideWhenMissing />
    </RecordFieldGrid>
  );
}

const OUTCOME_LABEL: Record<BackToBackOfficeRow['status'], string> = { OPEN: 'Outcome', CLOSED: 'Closed', UNDONE: 'Undone' };

/** "Name · time" (· reason for an undo); null while OPEN. */
function outcomeLine(row: BackToBackOfficeRow): string | null {
  if (row.status === 'CLOSED') return `${row.closedBy ?? '—'} · ${fmtDateTime(row.closedAt)}`;
  if (row.status === 'UNDONE') return [row.undoneBy ?? '—', fmtDateTime(row.undoneAt), row.undoReason ?? ''].filter(Boolean).join(' · ');
  return null;
}

/** The office actions on an OPEN row — each only with its permission. */
function RowActions({ row, canClose, canUndo }: { row: BackToBackOfficeRow; canClose: boolean; canUndo: boolean }) {
  const [pending, setPending] = useState<BackToBackAction | null>(null);
  const mutation = useBackToBackAction(({ action }) => {
    toast.success(action === 'undo' ? 'Back-To-Back undone.' : `Replacement ${row.plannedVehicle} marked collected.`);
    setPending(null);
  });
  const run = (action: BackToBackAction) => ({ reason }: { reason: string }) =>
    mutation.mutate({ id: row.id, action, text: reason }, { onError: (err) => toast.error(err.message) });
  if (!canClose && !canUndo) return null;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {canClose && (
          <Button variant="command" size="dense" onClick={() => setPending('collected-separately')}>
            {`${row.plannedVehicle} collected separately`}
          </Button>
        )}
        {canUndo && <Button variant="danger" size="dense" onClick={() => setPending('undo')}>Undo Back-To-Back</Button>}
      </div>
      <ConfirmDialog
        open={pending === 'collected-separately'}
        onClose={() => setPending(null)}
        onConfirm={run('collected-separately')}
        loading={mutation.isPending}
        variant="warning"
        title={`Replacement ${row.plannedVehicle} collected separately?`}
        description={`${row.plannedVehicle} goes to Pending QC. ${row.actualVehicle}'s job continues with no replacement.`}
        reason={{ label: 'Note (optional)', placeholder: 'e.g. driver brought it back on Monday', required: false }}
        confirmLabel="Mark collected"
        cancelLabel="Keep open"
      />
      <ConfirmDialog
        open={pending === 'undo'}
        onClose={() => setPending(null)}
        onConfirm={run('undo')}
        loading={mutation.isPending}
        variant="danger"
        title="Undo this Back-To-Back?"
        description={`${row.actualVehicle}'s job is cancelled. ${row.customerVehicle}'s job goes back to Ready To Return with ${row.plannedVehicle} owed.`}
        reason={{ label: 'Reason for undoing', placeholder: 'e.g. wrong car collected' }}
        confirmLabel="Undo"
        cancelLabel="Keep it"
      />
    </>
  );
}
