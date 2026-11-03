'use client';

import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import RecordSection from '@/components/ui/record/RecordSection';
import { MissingValue, RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { HistoryButton } from './HistoryButton';
import JobAttachments from '../JobAttachments';

interface VehicleNotesCardProps {
  job: DetailingJob;
  canEdit: (field: string) => boolean;
  handleSave: (id: string, key: string, value: string) => void;
  onShowReplHistory: () => void;
}

/** Right card (2/5): replacement vehicle, notes, attachments. */
export default function VehicleNotesCard({ job: j, canEdit, handleSave, onShowReplHistory }: VehicleNotesCardProps) {
  // GET /api/detailing already unions photo_urls + visit + checklist (incl.
  // replacement) into photoUrls — see mapJobRow.
  const photoUrls = j.photoUrls ?? [];
  return (
    <RecordSection
      title="Vehicle & Notes"
      className="lg:col-span-2"
      headerAction={(
        <HistoryButton
          onClick={onShowReplHistory}
          icon="cycle"
          title="Replacement history — every unit that ever covered this vehicle, with assign/release dates"
          ariaLabel={`View replacement history for ${s(j.vehicleNumber) || 'job'}`}
        >
          Repl. History
        </HistoryButton>
      )}
    >
      <RecordFieldGrid>
        <RecordField label="Replacement Vehicle">
          <ReplacementVehicleValue plate={s(j.replacementVehicle)} decision={j.replacementDecision} />
        </RecordField>
        <RecordField label="Repl. Model" value={s(j.replacementVehicleModel)} />
        <RecordField label="Back to Back"><EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" variant="box" disabled={!canEdit('backToBack')} onSave={handleSave} /></RecordField>
        <RecordField label="Repl. Location" value={s(j.rplVehLocation)} />
        <RecordField label="User Email"><EditCell value={s(j.userEmail)} jobId={j.id} field="userEmail" variant="box" disabled={!canEdit('userEmail')} onSave={handleSave} /></RecordField>
        <RecordField label="Detail ID"><EditCell value={s(j.detailId)} jobId={j.id} field="detailId" variant="box" disabled={!canEdit('detailId')} onSave={handleSave} /></RecordField>
        <RecordField label="Action Taken" span="full">
          <p className="whitespace-pre-wrap text-xs text-neutral-700">
            {s(j.actionTaken) || <span className="text-neutral-400">— not filed from mobile yet</span>}
          </p>
        </RecordField>
        <RecordField label="Remarks" span="full"><EditArea value={s(j.remarks)} jobId={j.id} field="remarks" variant="box" disabled={!canEdit('remarks')} onSave={handleSave} /></RecordField>
        <RecordField label="Veh Repl Remarks" span="full"><EditArea value={s(j.vehReplRemarks)} jobId={j.id} field="vehReplRemarks" variant="box" disabled={!canEdit('vehReplRemarks')} onSave={handleSave} /></RecordField>
        <RecordField label={photoUrls.length > 0 ? `Attachment · ${photoUrls.length}` : 'Attachment'} span="full">
          <JobAttachments jobId={j.id} urls={photoUrls} workshopScopes={j.workshopScopes} checklistPhotos={j.checklistPhotos} />
        </RecordField>
      </RecordFieldGrid>
    </RecordSection>
  );
}

/**
 * Replacement plate, or — with no plate yet — the Yes/No decision so a job
 * waiting for a replacement doesn't read as "-".
 */
function ReplacementVehicleValue({ plate, decision }: { plate: string; decision: string | null | undefined }) {
  if (plate) return <span className="text-xs text-neutral-700">{plate}</span>;
  if (decision === 'NEEDED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-xs font-bold text-[var(--status-warning-fg)]">
        <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
        Yes — needed
      </span>
    );
  }
  if (decision === 'NONE') return <span className="text-xs text-neutral-500">No — not needed</span>;
  return <span className="text-xs"><MissingValue /></span>;
}
