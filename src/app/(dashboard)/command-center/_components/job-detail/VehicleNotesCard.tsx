'use client';

import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import RecordSection from '@/components/ui/record/RecordSection';
import { MissingValue, RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import JobAttachments from '../JobAttachments';
import { HistoryButton } from './HistoryButton';

interface VehicleNotesCardProps {
  job: DetailingJob;
  canEdit: (field: string) => boolean;
  handleSave: (id: string, key: string, value: string) => void;
  onShowReplHistory: () => void;
}

/** Right section (2/5): replacement vehicle, notes, attachments. */
export default function VehicleNotesCard({ job: j, canEdit, handleSave, onShowReplHistory }: VehicleNotesCardProps) {
  const photoUrls = j.photoUrls ?? [];
  const edit = (field: 'backToBack' | 'userEmail' | 'detailId') => (
    <EditCell value={s(j[field])} jobId={j.id} field={field} variant="box" disabled={!canEdit(field)} onSave={handleSave} />
  );
  const area = (field: 'remarks' | 'vehReplRemarks') => (
    <EditArea value={s(j[field])} jobId={j.id} field={field} variant="box" disabled={!canEdit(field)} onSave={handleSave} />
  );
  return (
    <RecordSection
      title="Vehicle & Notes"
      className="lg:col-span-2"
      headerAction={(
        <HistoryButton
          onClick={onShowReplHistory}
          title="Replacement history — every unit that ever covered this vehicle, with assign/release dates"
          ariaLabel={`View replacement history for ${s(j.vehicleNumber) || 'job'}`}
          icon="cycle"
        >
          Repl. History
        </HistoryButton>
      )}
    >
      <RecordFieldGrid cols={2}>
        <RecordField label="Replacement Vehicle">
          <ReplacementVehicleValue plate={s(j.replacementVehicle)} decision={j.replacementDecision} />
        </RecordField>
        <RecordField label="Repl. Model" value={j.replacementVehicleModel} />
        <RecordField label="Back to Back">{edit('backToBack')}</RecordField>
        <RecordField label="Repl. Location" value={j.rplVehLocation} />
        <RecordField label="User Email">{edit('userEmail')}</RecordField>
        <RecordField label="Detail ID">{edit('detailId')}</RecordField>
        <RecordField label="Action Taken" span="full">
          {/* The empty state carries meaning (filed from mobile only), so it is kept verbatim. */}
          <p className="whitespace-pre-wrap break-words text-xs text-neutral-700 [overflow-wrap:anywhere]">
            {s(j.actionTaken) || <span className="text-neutral-400">— not filed from mobile yet</span>}
          </p>
        </RecordField>
        <RecordField label="Remarks" span="full">{area('remarks')}</RecordField>
        <RecordField label="Veh Repl Remarks" span="full">{area('vehReplRemarks')}</RecordField>
        <RecordField label={photoUrls.length > 0 ? `Attachment · ${photoUrls.length}` : 'Attachment'} span="full">
          <JobAttachments jobId={j.id} urls={photoUrls} workshopScopes={j.workshopScopes} checklistPhotos={j.checklistPhotos} />
        </RecordField>
      </RecordFieldGrid>
    </RecordSection>
  );
}

/**
 * Replacement plate, or — with no plate yet — the Yes/No decision so a job
 * waiting for a replacement doesn't read as missing.
 */
function ReplacementVehicleValue({ plate, decision }: { plate: string; decision: string | null | undefined }) {
  if (plate) return <span className="text-xs text-neutral-700">{plate}</span>;
  if (decision === 'NEEDED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--status-warning-fg)]">
        <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
        Yes — needed
      </span>
    );
  }
  if (decision === 'NONE') return <span className="text-xs text-neutral-500">No — not needed</span>;
  return <span className="text-xs"><MissingValue /></span>;
}
