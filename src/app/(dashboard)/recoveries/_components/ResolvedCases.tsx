'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import type { BreakdownCase } from '../_lib/types';

/** How many resolved cases the collapsed history lists. */
const RESOLVED_LIMIT = 20;

function EvidenceThumbs({ photos }: { photos: NonNullable<BreakdownCase['mobilePhotos']> }) {
  if (photos.length === 0) return null;
  return (
    <div className="flex items-center gap-1">
      {photos.slice(0, 4).map((p) => (
        <a
          key={p.id}
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block size-9 overflow-hidden rounded border border-neutral-200 hover:ring-2 hover:ring-primary"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- evidence thumbnail served from /public/uploads */}
          <img src={p.url} alt="Mobile evidence" className="size-full object-cover" loading="lazy" /> {/* react-doctor-disable-line react-doctor/nextjs-no-img-element -- user-uploaded evidence thumbnail from /public/uploads; fixed-size, no responsive srcset needed */}
        </a>
      ))}
      {photos.length > 4 && <span className="text-xs text-neutral-500">+{photos.length - 4}</span>}
    </div>
  );
}

/** Collapsed history of resolved cases (case records, not mobile jobs). */
export default function ResolvedCases({ cases }: { cases: BreakdownCase[] }) {
  if (cases.length === 0) return null;
  const shown = cases.slice(0, RESOLVED_LIMIT);
  return (
    <details className="group">
      <summary className="cursor-pointer text-sm font-semibold text-neutral-500 hover:text-charcoal">
        {cases.length} resolved {cases.length === 1 ? 'case' : 'cases'}
        {cases.length > RESOLVED_LIMIT && <span className="font-normal"> · showing the {RESOLVED_LIMIT} most recent</span>}
      </summary>
      <div className="mt-3 space-y-2">
        {shown.map((c) => (
          <div key={c.id} className="card flex items-center gap-4 p-4 opacity-80">
            <PlateCell plate={c.vehicle.vehicleNumber} className="text-sm" />
            <span className="flex-1 truncate text-sm text-neutral-500" title={c.summary}>{c.summary}</span>
            <EvidenceThumbs photos={c.mobilePhotos ?? []} />
            <StatusBadge status={c.severity} size="sm" />
            <StatusBadge status="RESOLVED" size="sm" />
            <span className="whitespace-nowrap text-xs text-neutral-500">{fmtDateTime(c.resolvedAt)}</span>
          </div>
        ))}
      </div>
    </details>
  );
}
