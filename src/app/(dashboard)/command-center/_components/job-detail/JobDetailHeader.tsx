'use client';

import AgreementEditor from './AgreementEditor';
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
  canEditAgreement: boolean;
  date: string;
  slotKey: string;
  slotLabel: string;
  handleSave: (id: string, key: string, value: string) => void;
  onCancelJob: () => void;
}

/**
 * Identity header (shared RecordHeader, inline density): plate 20/600 with
 * the job ref pill, model · company (a fleet #N/A is dropped, not shown), the
 * rental pill, then the 36px command bar — reschedule (date | slot |
 * Reschedule), the status select with its tone dot, Reopen job and ⋮.
 */
export default function JobDetailHeader({ job: j, canEditAgreement, date, slotKey, slotLabel, handleSave, onCancelJob }: JobDetailHeaderProps) {
  const vehicleNumber = s(j.vehicleNumber);
  return (
    <RecordHeader
      className="flat-band mb-0"
      title={vehicleNumber || '—'}
      context={[j.vehicleModel, j.company].map((part) => (isMissing(part, FLEET_MISSING_TOKENS) ? null : s(part)))}
      // Rental state — only for the merged Open / Close Rental lane. Derived
      // from the replacement vehicle, so it follows assign/unassign with no
      // second field to keep in step (@/lib/rentalState).
      badges={(
        <>
          {j.latestJobRef && <span className="cc-pill tabular-nums" data-tone="outline">{j.latestJobRef}</span>}
          <AgreementEditor key={j.id} job={j} editable={canEditAgreement} handleSave={handleSave} />
          <RentalStatePill timeSlot={slotKey} replacementVehicle={j.replacementVehicle} />
        </>
      )}
      actions={
        <>
          <RescheduleControl
            jobId={j.id}
            vehicleNumber={vehicleNumber}
            date={date}
            slotKey={slotKey}
            handleSave={handleSave}
          />
          {/* Status, Reopen and ⋮ wrap together (right-aligned), never one by one. */}
          <div className="flex items-center gap-2">
            <JobStatusSelect jobId={j.id} status={j.status} vehicleNumber={vehicleNumber} onSave={handleSave} selectSize="dense" className="min-w-[9.5rem]" />
            <JobLifecycleButtons
              status={j.status}
              vehicleNumber={vehicleNumber}
              slotLabel={slotLabel}
              onReopen={() => handleSave(j.id, 'status', 'PENDING')}
              onCancel={onCancelJob}
            />
          </div>
        </>
      }
    />
  );
}
