'use client';

import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import { backToBackReasonLine } from '@/lib/backToBack/reasons';
import {
  B_JOB_CLOSED_FLAG,
  BACK_TO_BACK_STATUS_LABELS,
  commandCenterJobHref,
  type BackToBackOfficeRow,
} from '@/lib/backToBack/office';

const LINK = 'interactive inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-ink underline underline-offset-2';

const daysLabel = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * The "Back-To-Back" Needs-you chip's list: every OPEN Back-To-Back
 * (replacement A still owed), whatever its B job's status — an OPEN row
 * whose B job already closed is flagged for the office to confirm A. Each
 * row opens R's job or B's job (?job= deep link), where the panel holds the
 * actions. `onOpenJob` runs first: the page clears the Needs-you filter, which
 * would otherwise hide R's job in the Ready to Return section.
 */
export default function BackToBackOpenList({ rows, onOpenJob }: {
  rows: readonly BackToBackOfficeRow[];
  onOpenJob?: () => void;
}) {
  return (
    <section aria-labelledby="b2b-open-heading" className="cc-card p-4">
      <h2 id="b2b-open-heading" className="text-sm font-semibold text-ink">Back-To-Back · replacements owed</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-neutral-500">No open Back-To-Back.</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--color-warm-border)]">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-sm font-semibold text-ink">
                  {row.company} · <span className="tabular-nums">{daysLabel(row.daysPending)}</span>
                </p>
                <p className="text-sm text-neutral-600">
                  {`${row.customerVehicle} returned, ${row.actualVehicle} collected instead. Replacement ${row.plannedVehicle} owed.`}
                </p>
                <p className="text-xs text-neutral-500">{backToBackReasonLine(row.reason, row.reasonText)}</p>
              </div>
              <StatusBadge tone="warning">{BACK_TO_BACK_STATUS_LABELS.OPEN}</StatusBadge>
              {row.bJobClosed && <StatusBadge tone="danger">{B_JOB_CLOSED_FLAG}</StatusBadge>}
              <nav aria-label={`Jobs for Back-To-Back ${row.customerVehicle}`} className="flex flex-wrap gap-1">
                <Link href={commandCenterJobHref(row.sourceJobId)} onClick={onOpenJob} className={LINK}>{`${row.customerVehicle} job`}</Link>
                {row.bJobId && <Link href={commandCenterJobHref(row.bJobId)} onClick={onOpenJob} className={LINK}>{`${row.actualVehicle} job`}</Link>}
              </nav>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
