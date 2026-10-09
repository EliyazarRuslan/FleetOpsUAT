'use client';

import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import FieldRow from '../FieldRow';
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
    <div className="rounded-lg border border-neutral-200 overflow-hidden lg:col-span-2">
      <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-charcoal">Vehicle & Notes</h4>
        <button
          type="button"
          onClick={onShowReplHistory}
          title="Replacement history — every unit that ever covered this vehicle, with assign/release dates"
          aria-label={`View replacement history for ${s(j.vehicleNumber) || 'job'}`}
          className="interactive inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-3xs font-extrabold uppercase tracking-label text-neutral-600 hover:border-charcoal hover:text-charcoal"
        >
          <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
          </svg>
          Repl. History
        </button>
      </div>
      <div className="px-4 py-3 grid grid-cols-2 gap-3">
        <FieldRow label="Replacement Vehicle">
          <ReplacementVehicleValue plate={s(j.replacementVehicle)} decision={j.replacementDecision} />
        </FieldRow>
        <FieldRow label="Repl. Model">
          <span className="text-xs text-neutral-700">
            {s(j.replacementVehicleModel) || <span className="text-neutral-300">-</span>}
          </span>
        </FieldRow>
        <FieldRow label="Back to Back"><EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" variant="box" disabled={!canEdit('backToBack')} onSave={handleSave} /></FieldRow>
        <FieldRow label="Repl. Location"><span className="text-xs text-neutral-700">{s(j.rplVehLocation) || <span className="text-neutral-300">-</span>}</span></FieldRow>
        <FieldRow label="User Email"><EditCell value={s(j.userEmail)} jobId={j.id} field="userEmail" variant="box" disabled={!canEdit('userEmail')} onSave={handleSave} /></FieldRow>
        <FieldRow label="Detail ID"><EditCell value={s(j.detailId)} jobId={j.id} field="detailId" variant="box" disabled={!canEdit('detailId')} onSave={handleSave} /></FieldRow>
        <div className="col-span-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Action Taken</span>
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-neutral-700">
            {s(j.actionTaken) || <span className="text-neutral-300">— not filed from mobile yet</span>}
          </p>
        </div>
        <div className="col-span-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Remarks</span>
          <div className="mt-0.5"><EditArea value={s(j.remarks)} jobId={j.id} field="remarks" variant="box" disabled={!canEdit('remarks')} onSave={handleSave} /></div>
        </div>
        <div className="col-span-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Veh Repl Remarks</span>
          <div className="mt-0.5"><EditArea value={s(j.vehReplRemarks)} jobId={j.id} field="vehReplRemarks" variant="box" disabled={!canEdit('vehReplRemarks')} onSave={handleSave} /></div>
        </div>
        <div className="col-span-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
            {photoUrls.length > 0 ? `Attachment · ${photoUrls.length}` : 'Attachment'}
          </span>
          <div className="mt-0.5">
            <JobAttachments jobId={j.id} urls={photoUrls} workshopScopes={j.workshopScopes} checklistPhotos={j.checklistPhotos} />
          </div>
        </div>
      </div>
    </div>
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
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-amber-800">
        <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
        Yes — needed
      </span>
    );
  }
  if (decision === 'NONE') return <span className="text-xs text-neutral-500">No — not needed</span>;
  return <span className="text-xs text-neutral-300">-</span>;
}
