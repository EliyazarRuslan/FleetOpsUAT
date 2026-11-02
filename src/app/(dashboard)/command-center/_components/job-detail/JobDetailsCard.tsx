'use client';

import EditCell from '@/components/command-center/EditCell';
import TimeCell from '@/components/command-center/TimeCell';
import RecordSection from '@/components/ui/record/RecordSection';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { workshopScopesKey } from '../../_lib/workshopScopes';
import WorkshopScopeEditor from '../WorkshopScopeEditor';
import FailedHistory from './FailedHistory';
import CurrentMileageCell from './CurrentMileageCell';
import VehicleReadingsPanel from './VehicleReadingsPanel';
import { HistoryButton } from './HistoryButton';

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

/** Left section (3/5): editable job fields, workshop & scope editor, failed history. */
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
  const edit = (field: keyof DetailingJob & string) => (
    <EditCell value={s(j[field])} jobId={j.id} field={field} variant="box" disabled={!canEdit(field)} onSave={handleSave} />
  );
  return (
    <RecordSection
      title="Job Details"
      className="lg:col-span-3"
      bodyClassName="space-y-3"
      headerAction={(
        <HistoryButton
          onClick={onShowHistory}
          title="Job history — comments, status updates and actions"
          ariaLabel={`View history for ${s(j.vehicleNumber) || 'job'}`}
          icon="clock"
        >
          History
        </HistoryButton>
      )}
    >
      <RecordFieldGrid cols={2}>
        {/* Job PIC — the person who created the job. Seeded from the
            creator (or the vehicle's Fleet CCE) and editable here: the
            slot row shows it read-only, so this is its only edit surface. */}
        <RecordField label="Job PIC">{edit('jobPic')}</RecordField>
        {/* Company lives here rather than on the row — slot rows are
            read-only, so the expanded panel is the only inline surface. */}
        <RecordField label="Company">{edit('company')}</RecordField>
        <RecordField label="Customer Name">{edit('username')}</RecordField>
        <RecordField label="Customer Contact">{edit('contactNumber')}</RecordField>
        <RecordField label="Vehicle Model">{edit('vehicleModel')}</RecordField>
        <RecordField label="Job Time">
          <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" variant="box" disabled={!canEdit('jobTime')} onSave={handleSave} />
        </RecordField>
        <RecordField label="Attended By" value={j.attendedBy} />
        <RecordField label="Current Mileage"><CurrentMileageCell job={j} /></RecordField>
      </RecordFieldGrid>
      <VehicleReadingsPanel jobId={j.id} />
      <RecordFieldGrid cols={2}>
        <RecordField label="Address" span="full">{edit('address')}</RecordField>
        <RecordField label="Workshop & Job Scope" span="full">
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
      <RecordFieldGrid cols={2}>
        <RecordField label="Return By">{edit('retBy')}</RecordField>
      </RecordFieldGrid>
    </RecordSection>
  );
}
