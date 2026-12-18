'use client';

import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import RecordSection from '@/components/ui/record/RecordSection';
import { MissingValue, RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { HistoryButton } from './HistoryButton';
import JobAttachments from '../JobAttachments';
import { isSigningEligibleJob } from '@/lib/agreementSigning/eligibility';
import { normalizeWorkshopScopes } from '../../_lib/workshopScopes';

interface VehicleNotesCardProps {
  job: DetailingJob;
  /** Board lane (OPEN_RENTAL, CLOSE_RENTAL, …): the job's time slot, used for signing eligibility. */
  slotKey?: string;
  canEdit: (field: string) => boolean;
  handleSave: (id: string, key: string, value: string) => void;
  onShowReplHistory: () => void;
}

/** Right card (2fr): replacement vehicle, notes, attachments. */
export default function VehicleNotesCard({ job: j, slotKey, canEdit, handleSave, onShowReplHistory }: VehicleNotesCardProps) {
  // GET /api/detailing already unions photo_urls + visit + checklist (incl.
  // replacement) into photoUrls — see mapJobRow.
  const photoUrls = j.photoUrls ?? [];
  return (
    <RecordSection
      title="Vehicle and notes"
      headerAction={(
        <HistoryButton
          onClick={onShowReplHistory}
          icon="cycle"
          title="Replacement history — every unit that ever covered this vehicle, with assign/release dates"
          ariaLabel={`View replacement history for ${s(j.vehicleNumber) || 'job'}`}
        >
          Replacement history
        </HistoryButton>
      )}
    >
      <RecordFieldGrid>
        <RecordField label="Replacement vehicle">
          <ReplacementVehicleValue plate={s(j.replacementVehicle)} decision={j.replacementDecision} />
        </RecordField>
        <RecordField label="Replacement model" value={s(j.replacementVehicleModel)} />
        <RecordField label="Back to back"><EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" variant="box" disabled={!canEdit('backToBack')} onSave={handleSave} /></RecordField>
        <RecordField label="Replacement location" value={s(j.rplVehLocation)} />
        <RecordField label="User email"><EditCell value={s(j.userEmail)} jobId={j.id} field="userEmail" variant="box" disabled={!canEdit('userEmail')} onSave={handleSave} /></RecordField>
        <RecordField label="Detail ID"><EditCell value={s(j.detailId)} jobId={j.id} field="detailId" variant="box" disabled={!canEdit('detailId')} onSave={handleSave} /></RecordField>
        <RecordField label="Action taken" span="full">
          <p className="whitespace-pre-wrap text-sm text-ink">
            {s(j.actionTaken) || <span className="text-neutral-500">Not filed from the phone yet</span>}
          </p>
        </RecordField>
        <RecordField label="Remarks" span="full"><EditArea value={s(j.remarks)} jobId={j.id} field="remarks" variant="box" disabled={!canEdit('remarks')} onSave={handleSave} /></RecordField>
        <RecordField label="Replacement remarks" span="full"><EditArea value={s(j.vehReplRemarks)} jobId={j.id} field="vehReplRemarks" variant="box" disabled={!canEdit('vehReplRemarks')} onSave={handleSave} /></RecordField>
        <RecordField label={photoUrls.length > 0 ? `Attachments · ${photoUrls.length}` : 'Attachments'} span="full">
          <JobAttachments
            jobId={j.id}
            urls={photoUrls}
            workshopScopes={j.workshopScopes}
            checklistPhotos={j.checklistPhotos}
            signingEligible={isSigningEligibleJob({ ...j, timeSlot: slotKey }, normalizeWorkshopScopes(j.workshopScopes))}
          />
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
  if (plate) return <span className="text-sm font-semibold tabular-nums text-ink">{plate}</span>;
  if (decision === 'NEEDED') {
    return (
      <span className="cc-pill" data-tone="warning">
        <span className="cc-pill-dot" aria-hidden />
        Yes — needed
      </span>
    );
  }
  if (decision === 'NONE') return <span className="text-sm text-neutral-500">No — not needed</span>;
  return <span className="text-sm"><MissingValue /></span>;
}
