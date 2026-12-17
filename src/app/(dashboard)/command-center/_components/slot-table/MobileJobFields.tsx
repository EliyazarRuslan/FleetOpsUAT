'use client';

import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import CaseAttachments from '@/components/ui/case/CaseAttachments';
import TimeCell from '@/components/command-center/TimeCell';
import { ccrAssignBlockReason } from '@/lib/replacementGate';
import type { ChainSummary } from '@/lib/replacementChain';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { photoCaptionMap, withChecklistCaptions, workshopScopesKey } from '../../_lib/workshopScopes';
import FieldRow from '../FieldRow';
import WorkshopScopeEditor from '../WorkshopScopeEditor';
import CurrentMileageCell from '../job-detail/CurrentMileageCell';
import JobStatusSelect from '../job-detail/JobStatusSelect';
import LookupEditCell from '../job-detail/LookupEditCell';
import ReplacementCell from './ReplacementCell';

type Save = (id: string, key: string, value: string) => void;

interface MobileJobFieldsProps {
  job: DetailingJob;
  slotKey: string;
  chain: ChainSummary | undefined;
  canEdit: (field: string) => boolean;
  handleSave: Save;
  setSendTarget: (t: SendTarget | null) => void;
  onAssign: () => void;
}

const TEXT_FIELDS: { key: keyof DetailingJob & string; label: string }[] = [
  { key: 'vehicleModel', label: 'Vehicle model' },
];
const TEXT_FIELDS_AFTER_TIME: { key: keyof DetailingJob & string; label: string }[] = [
  { key: 'retBy', label: 'Return by' },
  { key: 'backToBack', label: 'Back to back' },
];
const CONTACT_FIELDS: { key: keyof DetailingJob & string; label: string }[] = [
  { key: 'username', label: 'Customer name' },
  { key: 'contactNumber', label: 'Customer contact' },
];

function ReadOnly({ value }: { value: string }) {
  return <span className="text-sm text-neutral-700">{value || <span className="text-neutral-500">—</span>}</span>;
}

function EditFields({ job, fields, canEdit, onSave }: { job: DetailingJob; fields: typeof TEXT_FIELDS; canEdit: (f: string) => boolean; onSave: Save }) {
  return (
    <>
      {fields.map((f) => (
        <FieldRow key={f.key} label={f.label}>
          <EditCell value={s(job[f.key])} jobId={job.id} field={f.key} disabled={!canEdit(f.key)} onSave={onSave} />
        </FieldRow>
      ))}
    </>
  );
}

function ScopeField({ job, slotKey, canEdit, handleSave, setSendTarget }: Omit<MobileJobFieldsProps, 'chain' | 'onAssign'>) {
  const breakdown = slotKey === 'BREAKDOWN';
  return (
    <WorkshopScopeEditor
      key={`${job.id}-${workshopScopesKey(job.workshopScopes)}`}
      jobId={job.id}
      pairs={job.workshopScopes ?? []}
      legacyWorkshop={s(job.sendToWorkshop)}
      legacyScope={s(job.jobScope)}
      onSave={handleSave}
      canEditScopes={canEdit('workshopScopes')}
      onSendJob={(pair, idx) => setSendTarget({ job, timeSlot: slotKey, scope: [pair.workshop, pair.scope].filter(Boolean).join(' — '), pairIndex: idx, currentCcr: pair.ccr })}
      onReadyToReturn={() => handleSave(job.id, 'status', 'READY_RETURN')}
      assignBlockedReason={breakdown ? null : ccrAssignBlockReason(job.replacementDecision, job.replacementVehicle)}
      assignLabel={breakdown ? 'SRT' : 'CCR'}
      scopeCategory={breakdown ? 'RECOVERY' : 'DETAILING'}
    />
  );
}

function NotesFields({ job, canEdit, handleSave }: Pick<MobileJobFieldsProps, 'job' | 'canEdit' | 'handleSave'>) {
  const photos = job.photoUrls ?? [];
  return (
    <>
      <div className="col-span-2">
        <FieldRow label="Address">
          <EditCell value={s(job.address)} jobId={job.id} field="address" disabled={!canEdit('address')} onSave={handleSave} />
        </FieldRow>
      </div>
      <div className="col-span-2">
        <FieldRow label="Remarks">
          <EditArea value={s(job.remarks)} jobId={job.id} field="remarks" disabled={!canEdit('remarks')} onSave={handleSave} />
        </FieldRow>
      </div>
      <div className="col-span-2">
        <FieldRow label="Veh repl remarks">
          <EditArea value={s(job.vehReplRemarks)} jobId={job.id} field="vehReplRemarks" disabled={!canEdit('vehReplRemarks')} onSave={handleSave} />
        </FieldRow>
      </div>
      <div className="col-span-2">
        <FieldRow label={photos.length > 0 ? `Attachment · ${photos.length}` : 'Attachment'}>
          <CaseAttachments
            urls={photos}
            captions={withChecklistCaptions(photoCaptionMap(job.workshopScopes), job.checklistPhotos)}
            label={`${s(job.vehicleNumber) || 'Job'} attachments`}
            showTitle={false}
            emptyText="No attachments yet."
          />
        </FieldRow>
      </div>
      <div className="col-span-2">
        <FieldRow label="CCR/SRT progress">
          <ScopeProgress jobId={job.id} workshopScopes={job.workshopScopes ?? []} />
        </FieldRow>
      </div>
    </>
  );
}

/** The expanded field grid under a mobile job card. */
export default function MobileJobFields(props: MobileJobFieldsProps) {
  const { job: j, chain, canEdit, handleSave, onAssign } = props;
  return (
    <div className="grid grid-cols-2 gap-3 border-t border-neutral-100 bg-neutral-50/60 px-4 py-3 text-sm">
      <FieldRow label="Status">
        <JobStatusSelect jobId={j.id} status={j.status} vehicleNumber={s(j.vehicleNumber)} onSave={handleSave} selectSize="md" />
      </FieldRow>
      <FieldRow label="Replacement">
        <ReplacementCell job={j} chain={chain} onSave={handleSave} onAssign={onAssign} />
      </FieldRow>
      <FieldRow label="Repl. model"><ReadOnly value={s(j.replacementVehicleModel)} /></FieldRow>
      <FieldRow label="Repl. location"><ReadOnly value={s(j.rplVehLocation)} /></FieldRow>
      <div className="col-span-2">
        <FieldRow label="Workshop & job scope"><ScopeField {...props} /></FieldRow>
      </div>
      <FieldRow label="Job PIC">
        <LookupEditCell list="pic" value={s(j.jobPic)} jobId={j.id} field="jobPic" disabled={!canEdit('jobPic')} onSave={handleSave} />
      </FieldRow>
      <EditFields job={j} fields={TEXT_FIELDS} canEdit={canEdit} onSave={handleSave} />
      <FieldRow label="Job time">
        <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" disabled={!canEdit('jobTime')} onSave={handleSave} />
      </FieldRow>
      <EditFields job={j} fields={TEXT_FIELDS_AFTER_TIME} canEdit={canEdit} onSave={handleSave} />
      <FieldRow label="Attended by"><ReadOnly value={s(j.attendedBy)} /></FieldRow>
      <FieldRow label="Current mileage"><CurrentMileageCell job={j} /></FieldRow>
      <EditFields job={j} fields={CONTACT_FIELDS} canEdit={canEdit} onSave={handleSave} />
      <NotesFields job={j} canEdit={canEdit} handleSave={handleSave} />
    </div>
  );
}
