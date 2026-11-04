'use client';

import type { ReactNode } from 'react';
import { RowOpenButton, TD, TruncCell, rowClickProps } from '@/components/ui/table';
import { timeAgo } from '@/lib/breakdownTone';
import { fmtDateTime } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import { STICKY_FIRST, type CaseColumn, type CaseColumnKey } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';
import { CaseActions, CategoryBadges, CceCell, SrtPoolCell, UrgencyBadge, VehicleCell } from './CaseCells';

interface CellContext {
  selected: boolean;
  /** Urgency stacks under the category below 1920px (both badge columns shown). */
  stackUrgency: boolean;
  closing: boolean;
  onCloseCase: (c: BreakdownCase) => void;
  onOpen: () => void;
}

type CellRenderer = (c: BreakdownCase, ctx: CellContext) => ReactNode;

const CELLS: Record<CaseColumnKey, CellRenderer> = {
  vehicle: (c, { onOpen }) => (
    <RowOpenButton onOpen={onOpen} label={c.vehicle.vehicleNumber}>
      <VehicleCell breakdownCase={c} />
    </RowOpenButton>
  ),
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
      <span className="mt-0.5 block text-xs font-medium text-ink">{timeAgo(c.minutesSinceReport)}</span>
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
  cce: (c) => <CceCell breakdownCase={c} className="max-w-[8rem] text-neutral-600" />,
  srt: (c) => <SrtPoolCell breakdownCase={c} />,
  actions: (c, { closing, onCloseCase }) => <CaseActions breakdownCase={c} onCloseCase={onCloseCase} closing={closing} />,
};

/** Opaque row backgrounds, so the sticky Vehicle cell never shows rows sliding beneath it. */
function rowBg(selected: boolean, urgent: boolean): string {
  if (selected) return 'bg-[var(--status-warning-bg)]';
  if (urgent) return 'bg-[var(--status-danger-bg)] group-hover:bg-[var(--status-danger-bg)]/70';
  return 'bg-[var(--color-surface-raised)] group-hover:bg-[var(--color-muted-bg)]';
}

interface CaseTableRowProps {
  breakdownCase: BreakdownCase;
  columns: CaseColumn[];
  stackUrgency: boolean;
  /** This case is open in the drawer. */
  selected: boolean;
  closing: boolean;
  /** Open the case detail drawer. */
  onOpen: () => void;
  onCloseCase: (c: BreakdownCase) => void;
}

/** One open case: the plate is the row's real button; a click anywhere else on the row opens the drawer too. */
export default function CaseTableRow({ breakdownCase: c, columns, stackUrgency, selected, closing, onOpen, onCloseCase }: CaseTableRowProps) {
  const bg = rowBg(selected, c.urgency === 'URGENT');
  const ctx: CellContext = { selected, stackUrgency, closing, onCloseCase, onOpen };
  return (
    <tr className="group cursor-pointer" {...rowClickProps(onOpen)} aria-current={selected || undefined}>
      {columns.map((col) => (
        <td
          key={col.key}
          className={cn(TD, bg, col.className, col.key === 'vehicle' && STICKY_FIRST)}
        >
          {CELLS[col.key](c, ctx)}
        </td>
      ))}
    </tr>
  );
}
