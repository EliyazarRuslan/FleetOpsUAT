import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { formatDueDate, relativeDue } from '@/lib/mobile/dueDate';
import type { LtaInspection } from '@/app/(dashboard)/lta-inspections/_components/types';

/** LTA statuses the keyword lookup can't infer (PASSED / RENEWED). */
const LTA_STATUS_TONE: Record<string, StatusTone> = {
  PENDING: 'warning',
  BOOKED: 'info',
  PASSED: 'success',
  FAILED: 'danger',
  RENEWED: 'info',
};

/** One inspection: plate, readable due date, relative urgency, office status, remarks. */
export default function InspectionCard({ row }: { row: LtaInspection }) {
  return (
    <article className="card flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="m-0 text-lg font-bold tracking-label text-charcoal">{row.vehicleNumber}</h3>
          {row.model && <p className="break-words text-mobile-support text-neutral-600">{row.model}</p>}
        </div>
        <StatusBadge status={row.status || 'Unknown'} tone={LTA_STATUS_TONE[row.status]} className="shrink-0" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-mobile-body text-charcoal">
          <span className="text-neutral-600">Due </span>
          {formatDueDate(row.inspectionDueDate)}
        </p>
        <StatusWordBadge word={relativeDue(row.daysLeft)} />
      </div>
      {row.remarks && <p className="break-words text-mobile-support text-neutral-700">{row.remarks}</p>}
    </article>
  );
}
