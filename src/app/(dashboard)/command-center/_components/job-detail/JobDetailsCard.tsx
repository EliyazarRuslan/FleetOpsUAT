'use client';

import EditCell from '@/components/command-center/EditCell';
import TimeCell from '@/components/command-center/TimeCell';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { workshopScopesKey } from '../../_lib/workshopScopes';
import WorkshopScopeEditor from '../WorkshopScopeEditor';
import RecordSection from '@/components/ui/record/RecordSection';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { HistoryButton } from './HistoryButton';
import EarlyJobToggle from '../early-jobs/EarlyJobToggle';
import FailedHistory from './FailedHistory';
import LookupEditCell from './LookupEditCell';
import CurrentMileageCell from './CurrentMileageCell';
import VehicleReadingsPanel from './VehicleReadingsPanel';

interface JobDetailsCardProps {
  job: DetailingJob;
  slotKey: string;
  canEdit: (field: string) => boolean;
  /** Replacement-gate reason blocking CCR handoff, or null when clear. */
  assignBlocked: string | null;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  onShowHistory: () => void;
}

/** Left card (3fr): editable job fields, dashboard checks, workshop and scope editor, failed history. */
export default function JobDetailsCard({
  job: j,
  slotKey,
  canEdit,
  assignBlocked,
  handleSave,
  setSendTarget,
  onShowHistory,
}: JobDetailsCardProps) {
  const isBreakdownLane = slotKey === 'BREAKDOWN';
  return (
    <RecordSection
      title="Job details"
      bodyClassName="space-y-4"
      headerAction={(
        <HistoryButton onClick={onShowHistory} icon="clock" title="Job history — comments, status updates and actions" ariaLabel={`View history for ${s(j.vehicleNumber) || 'job'}`}>
          History
        </HistoryButton>
      )}
    >
      <RecordFieldGrid>
        {/* Job PIC — the person who created the job. Seeded from the
            creator (or the vehicle's Fleet CCE) and editable here: the
            slot row shows it read-only, so this is its only edit surface. */}
        <RecordField label="Job PIC"><LookupEditCell list="pic" value={s(j.jobPic)} jobId={j.id} field="jobPic" disabled={!canEdit('jobPic')} onSave={handleSave} /></RecordField>
        {/* Company lives here rather than on the row — slot rows are
            read-only, so the expanded panel is the only inline surface. */}
        <RecordField label="Company"><LookupEditCell list="customer" value={s(j.company)} jobId={j.id} field="company" disabled={!canEdit('company')} onSave={handleSave} /></RecordField>
        <RecordField label="Customer name"><EditCell value={s(j.username)} jobId={j.id} field="username" variant="box" disabled={!canEdit('username')} onSave={handleSave} /></RecordField>
        <RecordField label="Customer contact"><EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" variant="box" disabled={!canEdit('contactNumber')} onSave={handleSave} /></RecordField>
        <RecordField label="Vehicle model"><EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" variant="box" disabled={!canEdit('vehicleModel')} onSave={handleSave} /></RecordField>
        <RecordField label="Job time">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" variant="box" disabled={!canEdit('jobTime')} onSave={handleSave} />
            </div>
            <EarlyJobToggle jobId={j.id} />
          </div>
        </RecordField>
        <RecordField label="Attended by" value={s(j.attendedBy)} />
        <RecordField label="Current mileage"><CurrentMileageCell job={j} /></RecordField>
      </RecordFieldGrid>
      <VehicleReadingsPanel jobId={j.id} />
      <RecordFieldGrid>
        <RecordField label="Address" span="full"><EditCell value={s(j.address)} jobId={j.id} field="address" variant="box" disabled={!canEdit('address')} onSave={handleSave} /></RecordField>
        <RecordField label="Workshop and job scope" span="full">
          <WorkshopScopeEditor
              key={`big-${j.id}-${workshopScopesKey(j.workshopScopes)}`}
              jobId={j.id}
              pairs={j.workshopScopes ?? []}
              legacyWorkshop={s(j.sendToWorkshop)}
              legacyScope={s(j.jobScope)}
              onSave={handleSave}
              canEditScopes={canEdit('workshopScopes')}
              onSendJob={(pair, idx) => setSendTarget({ job: j, timeSlot: slotKey, scope: [pair.workshop, pair.scope].filter(Boolean).join(' — '), pairIndex: idx, currentCcr: pair.ccr })}
              onReadyToReturn={() => handleSave(j.id, 'status', 'READY_RETURN')}
              assignBlockedReason={isBreakdownLane ? null : assignBlocked}
              assignLabel={isBreakdownLane ? 'SRT' : 'CCR'}
              scopeCategory={isBreakdownLane ? 'RECOVERY' : 'DETAILING'}
            />
        </RecordField>
      </RecordFieldGrid>
      <FailedHistory jobId={j.id} workshopScopes={j.workshopScopes} />
      <RecordFieldGrid>
        <RecordField label="Return by"><EditCell value={s(j.retBy)} jobId={j.id} field="retBy" variant="box" disabled={!canEdit('retBy')} onSave={handleSave} /></RecordField>
      </RecordFieldGrid>
    </RecordSection>
  );
}
