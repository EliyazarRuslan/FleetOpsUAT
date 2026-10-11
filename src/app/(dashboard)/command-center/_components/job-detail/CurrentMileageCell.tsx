import { formatKm } from '@/lib/mileage';
import { fmtDateTime } from '@/lib/format/date';
import type { DetailingJob } from '../../_lib/types';

/**
 * Current Mileage on the Command Center job panels — the latest odometer
 * reading a CCR keyed in on the mobile Start sheet, with who/when beneath.
 * Read-only: the reading only ever comes from the vehicle's dashboard.
 */
export default function CurrentMileageCell({ job }: { job: Pick<DetailingJob, 'currentMileage' | 'currentMileageAt' | 'currentMileageBy'> }) {
  if (job.currentMileage == null) {
    return <span className="text-xs text-neutral-300">-</span>;
  }
  const meta = [job.currentMileageBy, job.currentMileageAt ? fmtDateTime(job.currentMileageAt) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className="flex flex-col">
      <span className="tabular-nums text-xs font-semibold text-charcoal">
        {formatKm(job.currentMileage)} <span className="text-neutral-500">km</span>
      </span>
      {meta && <span className="text-xs text-neutral-500">{meta}</span>}
    </span>
  );
}
