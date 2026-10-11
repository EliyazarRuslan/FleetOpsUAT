'use client';

import type { ReactNode } from 'react';
import { activateOnKey } from '@/lib/a11y';
import { timeAgo } from '@/lib/breakdownTone';
import { fmtDateTime } from '@/lib/format/date';
import { caseCce } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';
import { CaseActions, CategoryBadges, UrgencyBadge, VehicleCell } from './CaseCells';

interface CaseCardProps {
  breakdownCase: BreakdownCase;
  expanded: boolean;
  closing: boolean;
  /** Badges are dropped when every listed case shares the value. */
  showCategory: boolean;
  showUrgency: boolean;
  onToggle: () => void;
  onCloseCase: (c: BreakdownCase) => void;
  detail: ReactNode;
}

/** Below md: one open case as a card; the summary block toggles the detail. */
export default function CaseCard({ breakdownCase: c, expanded, closing, showCategory, showUrgency, onToggle, onCloseCase, detail }: CaseCardProps) {
  const cce = caseCce(c);
  return (
    <div className={c.urgency === 'URGENT' ? 'bg-red-50/30' : ''}>
      <div className="px-4 py-3">
        {/* Only the summary block toggles — the actions sit outside it so no
            control ends up nested inside the disclosure. */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onClick={onToggle}
          onKeyDown={activateOnKey(onToggle)}
          className="interactive w-full cursor-pointer text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <VehicleCell breakdownCase={c} expanded={expanded} />
                {showCategory ? <CategoryBadges breakdownCase={c} /> : null}
                {showUrgency ? <UrgencyBadge breakdownCase={c} /> : null}
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-neutral-700">{c.summary}</p>
            </div>
            <span className="shrink-0 whitespace-nowrap text-xs text-neutral-500" title={fmtDateTime(c.reportedAt)}>{timeAgo(c.minutesSinceReport)}</span>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
          {c.customerName && <span>{c.customerName}</span>}
          {c.customerPhone && <span className="tabular-nums">{c.customerPhone}</span>}
          {c.location && <span className="truncate">{c.location}</span>}
          {cce && <span>CCE: {cce}</span>}
          <CaseActions breakdownCase={c} onCloseCase={onCloseCase} closing={closing} />
        </div>
      </div>
      {expanded && detail}
    </div>
  );
}
