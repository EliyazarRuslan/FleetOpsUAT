'use client';

import Dialog from '@/components/ui/Dialog';
import { DOW_LABELS, type IncentiveCategory } from './types';
import { fmtDayShort, fmtMoney, type AutoCell, type EvidenceRow, type WhyAmount } from './ledger.helpers';

/**
 * "Why this amount" — opens from an AUTO chip in the incentive tables. States
 * the rule in one sentence, shows gross → deductions → net, and lists the
 * evidence days (assigned jobs / roster slots / details) the number came
 * from. Each day links back into the time record row.
 */
export default function WhyAmountPopover({
  type,
  category,
  cell,
  why,
  onOpenDay,
  onClose,
}: {
  type: string;
  category: IncentiveCategory;
  cell: AutoCell;
  why: WhyAmount;
  onOpenDay: (date: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel={`Why ${type} is ${fmtMoney(cell.net)}`}
      header={
        <div>
          <p className="text-2xs font-semibold tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)] uppercase">
            Why this amount · {category === 'RECOVERY' ? 'Recovery' : 'Detailing'}
          </p>
          <p className="mt-0.5 font-display text-base font-semibold text-charcoal">{type}</p>
        </div>
      }
      footer={
        <p className="text-2xs text-neutral-500">
          {why.rows.length === 0
            ? 'No qualifying days yet this month.'
            : `${why.rows.length} qualifying day${why.rows.length === 1 ? '' : 's'} · click a day to open it in the record.`}
        </p>
      }
    >
      <div className="space-y-4 px-6 py-5">
        <p className="text-sm leading-relaxed text-neutral-700">{why.rule}</p>
        <AmountBreakdown cell={cell} />
        {why.rows.length > 0 && (
          <ol className="max-h-64 overflow-y-auto rounded-lg border border-[var(--color-warm-border)]" aria-label="Evidence days">
            {why.rows.map((row) => (
              <EvidenceItem key={row.date} row={row} onOpen={() => { onClose(); onOpenDay(row.date); }} />
            ))}
          </ol>
        )}
      </div>
    </Dialog>
  );
}

function AmountBreakdown({ cell }: { cell: AutoCell }) {
  return (
    <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-warm-border)] text-center">
      <Stat label="Auto" value={fmtMoney(cell.gross)} />
      <Stat label="Deductions" value={cell.deduction > 0 ? `−${fmtMoney(cell.deduction)}` : '—'} tone={cell.deduction > 0 ? 'danger' : 'muted'} />
      <Stat label="Net" value={fmtMoney(cell.net)} tone="strong" />
    </dl>
  );
}

const STAT_TONE = {
  default: 'text-charcoal',
  strong: 'text-charcoal font-extrabold',
  danger: 'text-[var(--color-danger)]',
  muted: 'text-neutral-400',
} as const;

function Stat({ label, value, tone = 'default' }: { label: string; value: string; tone?: keyof typeof STAT_TONE }) {
  return (
    <div className="bg-white px-2 py-2">
      <dt className="text-3xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">{label}</dt>
      <dd className={`mt-0.5 text-sm font-semibold tabular-nums ${STAT_TONE[tone]}`}>{value}</dd>
    </div>
  );
}

function EvidenceItem({ row, onOpen }: { row: EvidenceRow; onOpen: () => void }) {
  const weekday = new Date(`${row.date}T00:00:00Z`).getUTCDay() || 7;
  return (
    <li className="border-t border-[var(--color-warm-border)] first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        className="interactive flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-[var(--color-primary)]/5"
      >
        <span className="w-14 shrink-0 text-xs font-semibold text-charcoal tabular-nums">{fmtDayShort(row.date)}</span>
        <span className="w-8 shrink-0 text-3xs font-semibold text-neutral-400">{DOW_LABELS[weekday]}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-neutral-600">{row.label}</span>
        {row.amount != null && (
          <span className="shrink-0 text-xs font-semibold text-charcoal tabular-nums">{fmtMoney(row.amount)}</span>
        )}
      </button>
    </li>
  );
}
