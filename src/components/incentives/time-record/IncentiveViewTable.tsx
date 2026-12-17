'use client';

import { useState } from 'react';
import WhyAmountPopover from './WhyAmountPopover';
import { autoCell, fmtMoney, unattributedDeductions, whyAmount, type AutoCell } from './ledger.helpers';
import type { AutoAmountsView, IncentiveCategory, IncentiveRow, TimesheetDay } from './types';

const CELL = 'border-b border-[var(--color-warm-border)] px-3 py-1.5 text-sm';
const FOOT = 'border-t border-neutral-300 px-3 py-1.5';

interface RowView {
  row: IncentiveRow;
  /** Present only when the cell is the AUTO suggestion (nothing keyed). */
  auto: AutoCell | null;
  value: number | null;
}

function rowViews(display: IncentiveRow[], amounts: AutoAmountsView): RowView[] {
  return display.map((row) => {
    const auto = row.amountCcr == null ? autoCell(row.incentiveType, amounts) : null;
    return { row, auto, value: row.amountCcr ?? auto?.net ?? null };
  });
}

/**
 * Read-only incentive table (S/N · type · Amount $ CCR · Amount $ Admin).
 * AUTO cells are net of the deductions aimed at their own line kind and open
 * the "Why this amount" popover; deductions that belong to no single row
 * (job / legacy day deductions) sit on a red footer line so the Total is net.
 */
export default function IncentiveViewTable({
  category,
  display,
  amounts,
  days,
  onOpenDay,
}: {
  category: IncentiveCategory;
  display: IncentiveRow[];
  amounts: AutoAmountsView;
  days: TimesheetDay[];
  onOpenDay: (date: string) => void;
}) {
  const [why, setWhy] = useState<RowView | null>(null);
  const views = rowViews(display, amounts);
  const otherDeductions = unattributedDeductions(amounts, views.flatMap((v) => (v.auto ? [v.row.incentiveType] : [])));
  const totalCcr = views.reduce((s, v) => s + (v.value ?? 0), 0) - otherDeductions;
  const totalAdmin = display.reduce((s, r) => s + (r.amountAdmin ?? 0), 0);
  const whyData = why ? whyAmount(why.row.incentiveType, category, days) : null;

  return (
    <>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-xs font-semibold text-neutral-600">
            <th className="w-10 rounded-tl-lg px-3 py-2">S/N</th>
            <th className="px-3 py-2 text-left">CCR incentive type</th>
            <th className="w-36 px-3 py-2 text-right">Amount (SGD) (CCR)</th>
            <th className="w-40 rounded-tr-lg px-3 py-2 text-right">Amount (SGD) (admin check)</th>
          </tr>
        </thead>
        <tbody>
          {views.map((v, i) => (
            <tr key={v.row.incentiveType} className="bg-surface-raised">
              <td className={`${CELL} text-center text-neutral-500`}>{i + 1}</td>
              <td className={`${CELL} font-medium text-ink`}>{v.row.incentiveType}</td>
              <td className={`${CELL} text-right tabular-nums`}>
                {v.auto ? <AutoAmount cell={v.auto} type={v.row.incentiveType} onWhy={() => setWhy(v)} /> : v.value != null ? fmtMoney(v.value) : ''}
              </td>
              <td className={`${CELL} text-right tabular-nums`}>{v.row.amountAdmin != null ? fmtMoney(v.row.amountAdmin) : ''}</td>
            </tr>
          ))}
          {otherDeductions > 0 && (
            <tr className="bg-[var(--status-danger-bg)]/50 text-[var(--status-danger-fg)]">
              <td className={CELL} />
              <td className={`${CELL} text-xs font-semibold`}>Less job / day deductions</td>
              <td className={`${CELL} text-right font-semibold tabular-nums`}>{fmtMoney(-otherDeductions)}</td>
              <td className={CELL} />
            </tr>
          )}
          <tr className="bg-[var(--color-cream)]/70 font-bold text-ink">
            <td className={FOOT} />
            <td className={`${FOOT} text-right`}>Total</td>
            <td className={`${FOOT} text-right tabular-nums`}>{totalCcr ? fmtMoney(totalCcr) : ''}</td>
            <td className={`${FOOT} text-right tabular-nums`}>{totalAdmin ? fmtMoney(totalAdmin) : ''}</td>
          </tr>
        </tbody>
      </table>

      {why && why.auto && whyData && (
        <WhyAmountPopover
          type={why.row.incentiveType}
          category={category}
          cell={why.auto}
          why={whyData}
          onOpenDay={onOpenDay}
          onClose={() => setWhy(null)}
        />
      )}
    </>
  );
}

/** "Auto 10.00 −5.00" chip — the whole cell is the popover trigger. */
function AutoAmount({ cell, type, onWhy }: { cell: AutoCell; type: string; onWhy: () => void }) {
  return (
    <button
      type="button"
      onClick={onWhy}
      aria-haspopup="dialog"
      aria-label={`Why ${type} is ${fmtMoney(cell.net)}`}
      title="Auto-calculated — click for the rule and evidence days"
      className="interactive touch-hit inline-flex items-baseline gap-1 rounded-sm px-1 py-px hover:bg-[var(--color-primary)]/10"
    >
      <span className="rounded bg-[var(--color-primary)]/15 px-1 py-px text-xs font-bold text-[var(--color-primary-accessible)]">Auto</span>
      {cell.deduction > 0 ? (
        <>
          <span className="text-xs text-neutral-500 line-through">{fmtMoney(cell.gross)}</span>
          <span className="text-xs font-semibold text-[var(--status-danger-fg)]">{fmtMoney(-cell.deduction)}</span>
          <span className="font-semibold text-ink">{fmtMoney(cell.net)}</span>
        </>
      ) : (
        <span>{fmtMoney(cell.net)}</span>
      )}
    </button>
  );
}
