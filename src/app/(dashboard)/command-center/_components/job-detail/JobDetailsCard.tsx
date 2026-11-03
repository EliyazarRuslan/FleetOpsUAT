'use client';

import EditCell from '@/components/command-center/EditCell';
import TimeCell from '@/components/command-center/TimeCell';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { workshopScopesKey } from '../../_lib/workshopScopes';
import WorkshopScopeEditor from '../WorkshopScopeEditor';
import FieldRow from '../FieldRow';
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

/** Left card (3/5): editable job fields, workshop & scope editor, failed history. */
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
    <div className="rounded-lg border border-neutral-200 overflow-hidden lg:col-span-3">
      <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-charcoal">Job Details</h4>
        <button
          type="button"
          onClick={onShowHistory}
          title="Job history — comments, status updates and actions"
          aria-label={`View history for ${s(j.vehicleNumber) || 'job'}`}
          className="interactive inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs font-semibold text-neutral-600 hover:border-charcoal hover:text-charcoal"
        >
          <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          History
        </button>
      </div>
      <div className="px-4 py-3 grid grid-cols-2 gap-3">
        {/* Job PIC — the person who created the job. Seeded from the
            creator (or the vehicle's Fleet CCE) and editable here: the
            slot row shows it read-only, so this is its only edit surface. */}
        <FieldRow label="Job PIC"><LookupEditCell list="pic" value={s(j.jobPic)} jobId={j.id} field="jobPic" disabled={!canEdit('jobPic')} onSave={handleSave} /></FieldRow>
        {/* Company lives here rather than on the row — slot rows are
            read-only, so the expanded panel is the only inline surface. */}
        <FieldRow label="Company"><LookupEditCell list="customer" value={s(j.company)} jobId={j.id} field="company" disabled={!canEdit('company')} onSave={handleSave} /></FieldRow>
        <FieldRow label="Customer Name"><EditCell value={s(j.username)} jobId={j.id} field="username" variant="box" disabled={!canEdit('username')} onSave={handleSave} /></FieldRow>
        <FieldRow label="Customer Contact"><EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" variant="box" disabled={!canEdit('contactNumber')} onSave={handleSave} /></FieldRow>
        <FieldRow label="Vehicle Model"><EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" variant="box" disabled={!canEdit('vehicleModel')} onSave={handleSave} /></FieldRow>
        <FieldRow label="Job Time">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" variant="box" disabled={!canEdit('jobTime')} onSave={handleSave} />
            </div>
            <EarlyJobToggle jobId={j.id} />
          </div>
        </FieldRow>
        <FieldRow label="Attended By">
          <span className="text-xs text-neutral-700">
            {s(j.attendedBy) || <span className="text-neutral-300">-</span>}
          </span>
        </FieldRow>
        <FieldRow label="Current Mileage"><CurrentMileageCell job={j} /></FieldRow>
        <div className="col-span-2">
          <VehicleReadingsPanel jobId={j.id} />
        </div>
        <div className="col-span-2">
          <FieldRow label="Address"><EditCell value={s(j.address)} jobId={j.id} field="address" variant="box" disabled={!canEdit('address')} onSave={handleSave} /></FieldRow>
        </div>
        <div className="col-span-2">
          <span className="field-label text-xs font-semibold text-neutral-400">Workshop & Job Scope</span>
          <div className="mt-1.5">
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
          </div>
        </div>
        <FailedHistory jobId={j.id} workshopScopes={j.workshopScopes} />
        <FieldRow label="Return By"><EditCell value={s(j.retBy)} jobId={j.id} field="retBy" variant="box" disabled={!canEdit('retBy')} onSave={handleSave} /></FieldRow>
      </div>
    </div>
  );
}
