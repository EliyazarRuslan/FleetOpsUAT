'use client';

import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { timeAgo } from '@/lib/breakdownTone';
import { fmtDateTime } from '@/lib/format/date';
import { caseCce } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';
import { CaseActions, CategoryBadges, UrgencyBadge, VehicleCell } from './CaseCells';

interface CaseCardProps {
  breakdownCase: BreakdownCase;
  /** This case is open in the drawer. */
  selected: boolean;
  closing: boolean;
  /** Badges are dropped when every listed case shares the value. */
  showCategory: boolean;
  showUrgency: boolean;
  /** Open the case detail drawer. */
  onOpen: () => void;
  onCloseCase: (c: BreakdownCase) => void;
}

/** Below md: one open case as a card; the summary block opens the case drawer. */
export default function CaseCard({ breakdownCase: c, selected, closing, showCategory, showUrgency, onOpen, onCloseCase }: CaseCardProps) {
  const { name } = usePeopleDirectory();
  const cceCode = caseCce(c);
  const cce = cceCode ? name(cceCode) : '';
  return (
    <div className={c.urgency === 'URGENT' ? 'bg-[var(--status-danger-bg)]/30' : ''}>
      <div className="px-4 py-3">
        {/* Only the summary block opens the drawer — the actions sit outside
            it so no control ends up nested inside another. */}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`Open details for ${c.vehicle.vehicleNumber}`}
          aria-current={selected || undefined}
          onClick={onOpen}
          className="interactive dashboard-touch block w-full cursor-pointer rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <span className="flex items-start justify-between gap-2">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <VehicleCell breakdownCase={c} />
                {showCategory ? <CategoryBadges breakdownCase={c} /> : null}
                {showUrgency ? <UrgencyBadge breakdownCase={c} /> : null}
              </span>
              <span className="mt-2 line-clamp-2 block text-sm text-neutral-700">{c.summary}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-xs text-neutral-500" title={fmtDateTime(c.reportedAt)}>{timeAgo(c.minutesSinceReport)}</span>
          </span>
        </button>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
          {c.customerName && <span>{c.customerName}</span>}
          {c.customerPhone && <span className="tabular-nums">{c.customerPhone}</span>}
          {c.location && <span className="truncate">{c.location}</span>}
          {cce && <span>CCE: {cce}</span>}
          <CaseActions breakdownCase={c} onCloseCase={onCloseCase} closing={closing} />
        </div>
      </div>
    </div>
  );
}
