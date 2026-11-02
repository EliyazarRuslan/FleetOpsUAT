'use client';

import RentalStatePill from '@/components/command-center/RentalStatePill';
import RecordHeader from '@/components/ui/record/RecordHeader';
import { FLEET_MISSING_TOKENS, isMissing } from '@/lib/display';
import type { DetailingJob } from '../../_lib/types';
import { STATUS_OPTIONS, jobStatusDisplay, statusTintClass, s } from '../../_lib/constants';
import JobLifecycleButtons from './JobLifecycleButtons';
import RescheduleControl from './RescheduleControl';

interface JobDetailHeaderProps {
  job: DetailingJob;
  date: string;
  slotKey: string;
  slotLabel: string;
  handleSave: (id: string, key: string, value: string) => void;
  onCancelJob: () => void;
}

/**
 * Identity header: plate, status badge + rental pill, model and company, and
 * the essential actions (Reopen/Cancel, reschedule, status select). The badge
 * is the display; the select stays the editor with its own label.
 */
export default function JobDetailHeader({ job: j, date, slotKey, slotLabel, handleSave, onCancelJob }: JobDetailHeaderProps) {
  const vehicleNumber = s(j.vehicleNumber);
  const status = jobStatusDisplay(j.status);
  return (
    <RecordHeader
      eyebrow={slotKey === 'BREAKDOWN' ? 'Recovery Job' : 'Detailing Job'}
      title={vehicleNumber || '—'}
      context={[j.vehicleModel, j.company].map((part) => (isMissing(part, FLEET_MISSING_TOKENS) ? null : s(part)))}
      statuses={[{ label: status.label, tone: status.tone, title: 'Job status' }]}
      // Rental state — only for the merged Open / Close Rental lane. Derived
      // from the replacement vehicle, so it follows assign/unassign with no
      // second field to keep in step (@/lib/rentalState).
      badges={<RentalStatePill timeSlot={slotKey} replacementVehicle={j.replacementVehicle} />}
      actions={
        <>
          <JobLifecycleButtons
            status={j.status}
            vehicleNumber={vehicleNumber}
            slotLabel={slotLabel}
            onReopen={() => handleSave(j.id, 'status', 'PENDING')}
            onCancel={onCancelJob}
          />
          <RescheduleControl
            jobId={j.id}
            vehicleNumber={vehicleNumber}
            date={date}
            slotKey={slotKey}
            handleSave={handleSave}
          />
          <select
            aria-label={`Status for ${vehicleNumber || 'job'}`}
            value={j.status}
            onChange={(e) => handleSave(j.id, 'status', e.target.value)}
            className={`h-9 sm:h-7 rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-ink focus:outline-none ${statusTintClass(j.status)}`}
          >
            {/* Statuses outside the standard cycle (e.g. READY_RETURN) still
                need a visible option, else the select misreports the value. */}
            {!STATUS_OPTIONS.some((o) => o.value === j.status) && (
              <option value={j.status}>{j.status.replace(/_/g, ' ')}</option>
            )}
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </>
      }
    />
  );
}
