'use client';

import { DAY_TYPES, DAY_TYPE_LABEL, ROSTER_SLOTS, SLOT_LABEL, type PayoutCell, type PayoutReport, type PayoutRow } from '@/lib/breakdownRoster/types';
import EmptyState from '@/components/ui/EmptyState';
import { formatCurrency } from '@/lib/utils';
import { fmtSigned, payoutTotals } from '../_lib/payout.helpers';

// Below xl (1024px viewport) the Days, Duty and Adj. columns hide: days stack
// under the person and duty / adjustments under the total, so the matrix fits.
const NUM = 'px-2 py-2.5 text-right text-sm tabular-nums xl:px-3';
const CELL_HEAD = 'label-th whitespace-nowrap px-2 py-2 text-right xl:px-3';
const XL_COL = 'hidden xl:table-cell';

function CellView({ cell }: { cell: PayoutCell }) {
  if (cell.days === 0) return <td className={`${NUM} text-neutral-300`}>—</td>;
  return (
    <td className={NUM}>
      {/* Amount stacks under the day count so the 3×3 matrix fits the card at 1280px. */}
      <span className="block font-semibold text-charcoal">{cell.days}d</span>
      <span className="block whitespace-nowrap text-xs text-neutral-500">{formatCurrency(cell.amount)}</span>
    </td>
  );
}

function PayoutRowView({ row }: { row: PayoutRow }) {
  const days = row.workingDays.WEEKDAY + row.workingDays.SAT + row.workingDays.SUNPH;
  return (
    <tr className="border-t border-[var(--color-warm-border)] bg-white transition-colors hover:bg-[color-mix(in_srgb,var(--color-primary)_6%,white)]">
      <td className="px-4 py-2.5 text-sm font-medium text-charcoal">
        {row.name}
        <span className="block text-xs font-normal tabular-nums text-neutral-500 xl:hidden">{days} days</span>
      </td>
      <td className={`${NUM} ${XL_COL} text-neutral-600`} title={`${row.workingDays.WEEKDAY} weekday · ${row.workingDays.SAT} Sat · ${row.workingDays.SUNPH} Sun/PH`}>{days}</td>
      {DAY_TYPES.map((dt) => ROSTER_SLOTS.map((slot) => <CellView key={`${dt}-${slot}`} cell={row.cells[slot][dt]} />))}
      <td className={`${NUM} ${XL_COL} text-charcoal`}>{formatCurrency(row.dutyAmount)}</td>
      <td className={`${NUM} ${XL_COL} ${row.adjustments === 0 ? 'text-neutral-300' : row.adjustments > 0 ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]'}`}>
        {row.adjustments === 0 ? '—' : fmtSigned(row.adjustments, formatCurrency)}
      </td>
      <td className={`${NUM} font-semibold text-charcoal`}>
        {formatCurrency(row.total)}
        <span className="block whitespace-nowrap text-xs font-normal text-neutral-500 xl:hidden">Duty {formatCurrency(row.dutyAmount)}</span>
        {row.adjustments !== 0 && (
          <span className="block whitespace-nowrap text-xs font-normal text-neutral-500 xl:hidden">Adj. {fmtSigned(row.adjustments, formatCurrency)}</span>
        )}
      </td>
    </tr>
  );
}

function TotalsRow({ rows }: { rows: readonly PayoutRow[] }) {
  const t = payoutTotals(rows);
  return (
    <tr className="border-t-2 border-[var(--color-warm-border)] bg-neutral-50/80">
      <th scope="row" className="px-4 py-2.5 text-left text-sm font-semibold text-neutral-600">Total</th>
      <td className={`${NUM} ${XL_COL} text-neutral-400`} />
      {DAY_TYPES.map((dt) => ROSTER_SLOTS.map((slot) => (
        <td key={`${dt}-${slot}`} className={`${NUM} font-semibold text-neutral-600`}>{t.days[slot][dt] > 0 ? `${t.days[slot][dt]}d` : '—'}</td>
      )))}
      <td className={`${NUM} ${XL_COL} font-semibold text-charcoal`}>{formatCurrency(t.dutyAmount)}</td>
      <td className={`${NUM} ${XL_COL} font-semibold text-charcoal`}>{t.adjustments === 0 ? '—' : fmtSigned(t.adjustments, formatCurrency)}</td>
      <td className={`${NUM} font-bold text-charcoal`}>
        {formatCurrency(t.total)}
        <span className="block whitespace-nowrap text-xs font-normal text-neutral-500 xl:hidden">Duty {formatCurrency(t.dutyAmount)}</span>
        {t.adjustments !== 0 && (
          <span className="block whitespace-nowrap text-xs font-normal text-neutral-500 xl:hidden">Adj. {fmtSigned(t.adjustments, formatCurrency)}</span>
        )}
      </td>
    </tr>
  );
}

/** Per-person payout: days × amount per slot and day type, duty $, adjustments, total (headed "Projected" while the month has days to come). */
export default function PayoutTable({ report, projected = false }: { report: PayoutReport; projected?: boolean }) {
  return (
    <section className="card overflow-hidden" aria-label={projected ? 'Projected payout by person' : 'Payout by person'}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse xl:min-w-[900px]">
          <thead>
            <tr className="bg-neutral-50/80">
              <th scope="col" rowSpan={2} className="label-th px-4 py-2 text-left">Person</th>
              <th scope="col" rowSpan={2} className={`${CELL_HEAD} ${XL_COL}`}>Days</th>
              {DAY_TYPES.map((dt) => (
                <th key={dt} scope="colgroup" colSpan={3} className="border-l border-[var(--color-warm-border)] px-3 pb-0 pt-2 text-center text-xs font-semibold text-neutral-600">
                  {DAY_TYPE_LABEL[dt]}
                </th>
              ))}
              <th scope="col" rowSpan={2} className={`${CELL_HEAD} ${XL_COL} border-l border-[var(--color-warm-border)]`}>{projected ? 'Projected duty' : 'Duty'}</th>
              <th scope="col" rowSpan={2} className={`${CELL_HEAD} ${XL_COL}`}>Adj.</th>
              <th scope="col" rowSpan={2} className={`${CELL_HEAD} border-l border-[var(--color-warm-border)] xl:border-l-0`}>{projected ? 'Projected total' : 'Total'}</th>
            </tr>
            <tr className="bg-neutral-50/80">
              {DAY_TYPES.map((dt) => ROSTER_SLOTS.map((slot) => (
                <th key={`${dt}-${slot}`} scope="col" className={`${CELL_HEAD} ${slot === 1 ? 'border-l border-[var(--color-warm-border)]' : ''}`}>{SLOT_LABEL[slot]}</th>
              )))}
            </tr>
          </thead>
          <tbody>
            {report.rows.length === 0 && (
              <tr><td colSpan={14} className="border-t border-[var(--color-warm-border)] px-4 py-4"><EmptyState compact bare title="No SRT crew on the roster this month" /></td></tr>
            )}
            {report.rows.map((row) => <PayoutRowView key={row.userId} row={row} />)}
          </tbody>
          {report.rows.length > 0 && <tfoot><TotalsRow rows={report.rows} /></tfoot>}
        </table>
      </div>
    </section>
  );
}
