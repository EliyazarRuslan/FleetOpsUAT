'use client';

import RentalStatePill from '@/components/command-center/RentalStatePill';
import type { DetailingJob } from '../../_lib/types';
import { STATUS_OPTIONS, statusTintClass, s } from '../../_lib/constants';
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
        {/* Status */}
        <select
          aria-label={`Status for ${vehicleNumber || 'job'}`}
          value={j.status}
          onChange={(e) => handleSave(j.id, 'status', e.target.value)}
          className={`h-9 sm:h-7 rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal ${statusTintClass(j.status)}`}
        >
          {/* Statuses outside the standard cycle (e.g. READY_RETURN) still
              need a visible option, else the select misreports the value. */}
          {!STATUS_OPTIONS.some((o) => o.value === j.status) && (
            <option value={j.status}>{j.status.replace(/_/g, ' ')}</option>
          )}
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  );
}
