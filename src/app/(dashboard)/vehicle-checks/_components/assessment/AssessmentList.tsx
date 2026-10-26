'use client';

import SkeletonRow from '@/components/ui/SkeletonRow';
import StatusBadge from '@/components/ui/StatusBadge';
import { PLATE_COL, PlateCell, RowOpenButton, TD, TH, rowClickProps } from '@/components/ui/table';
import { fmtSgDateTime } from '@/lib/sgTime';
import { cn } from '@/lib/utils';
import { billableSummary, money, STATUS_LABEL, STATUS_TONE } from '../../_lib/assessment/format';
import type { AssessListRow } from '../../_lib/assessment/types';

interface AssessmentListProps {
  rows: readonly AssessListRow[];
  loading: boolean;
  selectedId: string | null;
  /** Check-in being opened (POST in flight). */
  openingId: string | null;
  /** May open a check-in that has no assessment yet (damage:assess). */
  canOpenNew: boolean;
  onOpen: (row: AssessListRow) => void;
}

const WIDE = 'hidden lg:table-cell';
const COLUMNS = [
  { label: 'Checked in' }, { label: 'Plate' }, { label: 'Customer', className: WIDE }, { label: 'Assessment' },
  { label: 'Found' }, { label: 'Total', className: 'text-right' },
] as const;

function AssessmentCell({ row, opening }: { row: AssessListRow; opening: boolean }) {
  if (opening) return <span className="text-xs text-neutral-500">Opening…</span>;
  if (!row.assessment) return <StatusBadge tone="warning" size="sm">Not started</StatusBadge>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-semibold tabular-nums text-charcoal">{row.assessment.ref}</span>
      <StatusBadge tone={STATUS_TONE[row.assessment.status]} size="sm">{STATUS_LABEL[row.assessment.status]}</StatusBadge>
    </span>
  );
}

function CustomerCell({ row }: { row: AssessListRow }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="max-w-[12rem] truncate text-sm text-charcoal">{row.assessment?.customerName ?? '—'}</span>
      {row.agreementNo && <span className="text-xs tabular-nums text-neutral-500">{row.agreementNo}</span>}
    </span>
  );
}

const totalOf = (row: AssessListRow) => (row.assessment ? money(row.assessment.total) : '—');

interface RowProps { row: AssessListRow; selected: boolean; opening: boolean; openable: boolean; onOpen: (row: AssessListRow) => void }

function Row({ row, selected, opening, openable, onOpen }: RowProps) {
  const open = () => onOpen(row);
  return (
    <tr
      className={cn('border-t border-[var(--color-warm-border)] transition-colors', openable && 'cursor-pointer hover:bg-[var(--color-muted-bg)]', selected && 'bg-[var(--color-primary-50)]')}
      {...(openable ? rowClickProps(open) : {})}
    >
      <td className={cn(TD, 'whitespace-nowrap text-xs tabular-nums text-neutral-600')}>{fmtSgDateTime(row.lockedAt ?? row.capturedAt) || '—'}</td>
      <td className={cn(TD, PLATE_COL)}>
        {openable
          ? <RowOpenButton onOpen={open} label={`${row.plate} assessment`}><PlateCell plate={row.plate} /></RowOpenButton>
          : <PlateCell plate={row.plate} />}
      </td>
      <td className={cn(TD, WIDE)}><CustomerCell row={row} /></td>
      <td className={TD}><AssessmentCell row={row} opening={opening} /></td>
      <td className={cn(TD, 'text-xs text-neutral-600')}>{billableSummary(row)}</td>
      <td className={cn(TD, 'whitespace-nowrap text-right text-sm font-semibold tabular-nums text-charcoal')}>{totalOf(row)}</td>
    </tr>
  );
}

function Card({ row, opening, openable, onOpen }: Omit<RowProps, 'selected'>) {
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={!openable}
        onClick={() => onOpen(row)}
        className="interactive flex w-full flex-col gap-2 border-t border-[var(--color-warm-border)] px-4 py-3 text-left hover:bg-[var(--color-muted-bg)] disabled:cursor-default"
      >
        <span className="flex items-center justify-between gap-3">
          <PlateCell plate={row.plate} />
          <span className="text-sm font-semibold tabular-nums text-charcoal">{totalOf(row)}</span>
        </span>
        <span className="text-xs tabular-nums text-neutral-500">
          {fmtSgDateTime(row.lockedAt ?? row.capturedAt) || '—'}{row.assessment?.customerName ? ` · ${row.assessment.customerName}` : ''}
        </span>
        <AssessmentCell row={row} opening={opening} />
        <span className="text-xs text-neutral-600">{billableSummary(row)}</span>
      </button>
    </li>
  );
}

/** "To assess" / assessments table (cards under md), same shell as the checks list. */
export default function AssessmentList({ rows, loading, selectedId, openingId, canOpenNew, onOpen }: AssessmentListProps) {
  const openable = (r: AssessListRow) => r.assessment !== null || canOpenNew;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="bg-[var(--color-muted-bg)]">
            <tr>{COLUMNS.map((c) => <th key={c.label} scope="col" className={cn(TH, 'className' in c && c.className)}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 6 }, (_, i) => <SkeletonRow key={`skeleton-${i}`} cols={COLUMNS.length} />)
              : rows.map((r) => (
                <Row key={r.conditionId} row={r} selected={r.assessment?.id === selectedId} opening={openingId === r.conditionId} openable={openable(r)} onOpen={onOpen} />
              ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden">
        {loading
          ? Array.from({ length: 3 }, (_, i) => <li key={`skeleton-${i}`}><SkeletonRow as="div" cols={3} /></li>)
          : rows.map((r) => <Card key={r.conditionId} row={r} opening={openingId === r.conditionId} openable={openable(r)} onOpen={onOpen} />)}
      </ul>
    </>
  );
}
