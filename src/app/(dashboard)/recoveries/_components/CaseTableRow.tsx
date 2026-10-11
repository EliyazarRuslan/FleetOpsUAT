'use client';

import { Fragment, type ReactNode } from 'react';
import { TD, TruncCell } from '@/components/ui/table';
import { activateOnKey } from '@/lib/a11y';
import { timeAgo } from '@/lib/breakdownTone';
import { fmtDateTime } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import { caseCce, STICKY_FIRST, type CaseColumn, type CaseColumnKey } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';
import { CaseActions, CategoryBadges, SrtPoolCell, UrgencyBadge, VehicleCell } from './CaseCells';

interface CellContext {
  expanded: boolean;
  /** Urgency stacks under the category below 1920px (both badge columns shown). */
  stackUrgency: boolean;
  closing: boolean;
  onCloseCase: (c: BreakdownCase) => void;
}

type CellRenderer = (c: BreakdownCase, ctx: CellContext) => ReactNode;

const CELLS: Record<CaseColumnKey, CellRenderer> = {
  vehicle: (c, { expanded }) => <VehicleCell breakdownCase={c} expanded={expanded} />,
  category: (c, { stackUrgency }) => (
    <>
      <CategoryBadges breakdownCase={c} />
      {stackUrgency && <span className="mt-1 block min-[1920px]:hidden"><UrgencyBadge breakdownCase={c} /></span>}
    </>
  ),
  urgency: (c) => <UrgencyBadge breakdownCase={c} withSeverity />,
  customer: (c) => (
    <>
      <TruncCell text={c.customerName} className="max-w-[7rem] text-neutral-600 xl:max-w-[9rem]" />
      {c.customerPhone && <span className="mt-0.5 block whitespace-nowrap text-xs tabular-nums text-neutral-500">{c.customerPhone}</span>}
    </>
  ),
  location: (c) => <TruncCell text={c.location} className="max-w-[8rem] text-neutral-600" />,
  reported: (c) => (
    <span className="block whitespace-nowrap text-neutral-500">
      {fmtDateTime(c.reportedAt)}
      <span className="mt-0.5 block text-xs font-medium text-charcoal">{timeAgo(c.minutesSinceReport)}</span>
    </span>
  ),
  summary: (c) => (
    <>
      <TruncCell text={c.summary} className="max-w-[9rem] text-neutral-700 2xl:max-w-[12rem]" />
      {/* The Location column only shows from 1920px. */}
      {c.location && <TruncCell text={c.location} className="mt-0.5 max-w-[9rem] text-xs text-neutral-500 2xl:max-w-[12rem] min-[1920px]:hidden" />}
    </>
  ),
  workshop: (c) => <TruncCell text={c.workshopName} className="max-w-[8rem] text-neutral-600" />,
  cce: (c) => <TruncCell text={caseCce(c)} className="max-w-[8rem] text-neutral-600" />,
  srt: (c) => <SrtPoolCell breakdownCase={c} />,
  actions: (c, { closing, onCloseCase }) => <CaseActions breakdownCase={c} onCloseCase={onCloseCase} closing={closing} />,
};

/** Opaque row backgrounds, so the sticky Vehicle cell never shows rows sliding beneath it. */
function rowBg(expanded: boolean, urgent: boolean): string {
  if (expanded) return 'bg-amber-50';
  if (urgent) return 'bg-red-50 group-hover:bg-red-100/70';
  return 'bg-[var(--color-surface-raised)] group-hover:bg-[var(--color-muted-bg)]';
}

interface CaseTableRowProps {
  breakdownCase: BreakdownCase;
  columns: CaseColumn[];
  stackUrgency: boolean;
  expanded: boolean;
  closing: boolean;
  onToggle: () => void;
  onCloseCase: (c: BreakdownCase) => void;
  /** Expanded panel content, spanning every visible column. */
  detail: ReactNode;
}

/** One open case: a clickable summary row plus its expanded detail row. */
export default function CaseTableRow({ breakdownCase: c, columns, stackUrgency, expanded, closing, onToggle, onCloseCase, detail }: CaseTableRowProps) {
  const bg = rowBg(expanded, c.urgency === 'URGENT');
  const ctx: CellContext = { expanded, stackUrgency, closing, onCloseCase };
  return (
    <Fragment>
      <tr
        className="group cursor-pointer"
        onClick={onToggle}
        onKeyDown={(e) => { if (e.target === e.currentTarget) activateOnKey(onToggle)(e); }}
        tabIndex={0}
        aria-expanded={expanded}
      >
        {columns.map((col) => (
          <td
            key={col.key}
            className={cn(TD, bg, col.className, col.key === 'vehicle' && STICKY_FIRST)}
          >
            {CELLS[col.key](c, ctx)}
          </td>
        ))}
      </tr>
      {expanded && (
        // Shields the detail panel's own controls from the row toggle.
        <tr onClick={(e) => e.stopPropagation()}>
          <td colSpan={columns.length} className="p-0">{detail}</td>
        </tr>
      )}
    </Fragment>
  );
}
