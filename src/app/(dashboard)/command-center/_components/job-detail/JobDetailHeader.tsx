'use client';

import RentalStatePill from '@/components/command-center/RentalStatePill';
import RecordHeader from '@/components/ui/record/RecordHeader';
import { FLEET_MISSING_TOKENS, isMissing } from '@/lib/display';
import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import JobLifecycleButtons from './JobLifecycleButtons';
import RescheduleControl from './RescheduleControl';
import JobStatusSelect from './JobStatusSelect';

interface JobDetailHeaderProps {
  job: DetailingJob;
  date: string;
  slotKey: string;
  slotLabel: string;
  handleSave: (id: string, key: string, value: string) => void;
  onCancelJob: () => void;
}

/**
 * Identity header (shared RecordHeader, inline density): plate, model and
 * company (a fleet #N/A is dropped, not shown), the rental pill and the
 * essential actions — Reopen/Cancel, reschedule and the status select, which
 * stays the status display as on production's board.
 */
export default function JobDetailHeader({ job: j, date, slotKey, slotLabel, handleSave, onCancelJob }: JobDetailHeaderProps) {
  const vehicleNumber = s(j.vehicleNumber);
  return (
    <RecordHeader
      title={vehicleNumber || '—'}
      context={[j.vehicleModel, j.company].map((part) => (isMissing(part, FLEET_MISSING_TOKENS) ? null : s(part)))}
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
          <JobStatusSelect jobId={j.id} status={j.status} vehicleNumber={vehicleNumber} onSave={handleSave} className="w-36" />
        </>
      }
    />
  );
}
