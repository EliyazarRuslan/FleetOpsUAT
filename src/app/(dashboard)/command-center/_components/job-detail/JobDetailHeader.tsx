'use client';

import RentalStatePill from '@/components/command-center/RentalStatePill';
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

/** Header strip: plate/model/company, rental pill, lifecycle buttons, reschedule + status. */
export default function JobDetailHeader({ job: j, date, slotKey, slotLabel, handleSave, onCancelJob }: JobDetailHeaderProps) {
  const vehicleNumber = s(j.vehicleNumber);
  return (
    <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
      <span className="text-sm font-bold text-charcoal">{vehicleNumber}</span>
      <span className="text-xs text-neutral-500">{s(j.vehicleModel)}</span>
      <span className="text-xs text-neutral-400">|</span>
      <span className="text-xs text-neutral-500">{s(j.company)}</span>
      {/* Rental state — only for the merged Open / Close Rental lane. Derived
          from the replacement vehicle, so it follows assign/unassign with no
          second field to keep in step (@/lib/rentalState). */}
      <RentalStatePill timeSlot={slotKey} replacementVehicle={j.replacementVehicle} />
      <JobLifecycleButtons
        status={j.status}
        vehicleNumber={vehicleNumber}
        slotLabel={slotLabel}
        onReopen={() => handleSave(j.id, 'status', 'PENDING')}
        onCancel={onCancelJob}
      />
      <div className="ml-auto flex items-center gap-2">
        <RescheduleControl
          jobId={j.id}
          vehicleNumber={vehicleNumber}
          date={date}
          slotKey={slotKey}
          handleSave={handleSave}
        />
        <JobStatusSelect jobId={j.id} status={j.status} vehicleNumber={vehicleNumber} onSave={handleSave} className="w-36" />
      </div>
    </div>
  );
}
