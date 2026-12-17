'use client';

import { fmtDateTime } from '@/lib/format/date';
import SkeletonRow from '@/components/ui/SkeletonRow';
import StatusBadge from '@/components/ui/StatusBadge';
import { PLATE_COL, PlateCell, RefCell, RowOpenButton, TD, TH, rowClickProps } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { PreopenListRow } from '../_lib/api';
import { STATUS_LABEL, STATUS_TONE } from '../_lib/format';

interface PreopenListProps {
  rows: readonly PreopenListRow[];
  loading: boolean;
  /** The check open in the drawer. */
  selectedId: string | null;
  onOpen: (row: PreopenListRow) => void;
}

const COLUMNS = [
  { label: 'Ref' }, { label: 'Plate' }, { label: 'Status' }, { label: 'Open actions' }, { label: 'Submitted' }, { label: 'Workshop' },
] as const;

const NO_ACTIONS = 'No actions';
const openOf = (row: PreopenListRow) => (row.actionCount === 0 ? NO_ACTIONS : `${row.pendingCount}/${row.actionCount}`);
const openCardOf = (row: PreopenListRow) => (row.actionCount === 0 ? NO_ACTIONS : `${openOf(row)} open`);
const openTitle = (row: PreopenListRow) =>
  (row.actionCount === 0 ? 'This check raised no prep actions' : `${row.pendingCount} of ${row.actionCount} actions still open`);
const workshopOf = (row: PreopenListRow) => (row.workshopCount > 0 ? `${row.workshopCount} sent` : '—');

function Status({ row }: { row: PreopenListRow }) {
  return <StatusBadge tone={STATUS_TONE[row.status]} size="sm">{STATUS_LABEL[row.status]}</StatusBadge>;
}

function Submitted({ row }: { row: PreopenListRow }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="whitespace-nowrap text-xs tabular-nums text-neutral-600">{fmtDateTime(row.submittedAt) || '—'}</span>
      {row.submittedByName && <span className="max-w-[12rem] truncate text-xs text-neutral-500">{row.submittedByName}</span>}
    </span>
  );
}

interface RowProps { row: PreopenListRow; selected: boolean; onOpen: (row: PreopenListRow) => void }

function Row({ row, selected, onOpen }: RowProps) {
  const open = () => onOpen(row);
  return (
    <tr
      aria-current={selected ? 'true' : undefined}
      className={cn('cursor-pointer border-t border-[var(--color-warm-border)] transition-colors hover:bg-[var(--color-muted-bg)]', selected && 'bg-[var(--color-primary-50)]')}
      {...rowClickProps(open)}
    >
      <td className={TD}>
        <RowOpenButton onOpen={open} label={`${row.plate} pre-open check`}>
          <RefCell value={row.ref} className="text-xs font-semibold text-ink" />
        </RowOpenButton>
      </td>
      <td className={cn(TD, PLATE_COL)}><PlateCell plate={row.plate} /></td>
      <td className={TD}><Status row={row} /></td>
      <td className={cn(TD, 'text-sm tabular-nums', row.pendingCount > 0 ? 'font-semibold text-ink' : 'text-neutral-500')} title={openTitle(row)}>
        {openOf(row)}
      </td>
      <td className={TD}><Submitted row={row} /></td>
      <td className={cn(TD, 'whitespace-nowrap text-xs text-neutral-600')}>{workshopOf(row)}</td>
    </tr>
  );
}

function Card({ row, onOpen }: Omit<RowProps, 'selected'>) {
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => onOpen(row)}
        className="interactive dashboard-touch flex w-full flex-col gap-2 border-t border-[var(--color-warm-border)] px-4 py-3 text-left hover:bg-[var(--color-muted-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
      >
        <span className="flex items-center justify-between gap-3">
          <PlateCell plate={row.plate} />
          <span className="text-xs font-semibold tabular-nums text-ink">{row.ref}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Status row={row} />
          <span className="text-xs tabular-nums text-neutral-600" title={openTitle(row)}>{openCardOf(row)}</span>
          {row.workshopCount > 0 && <span className="text-xs text-neutral-600">· Workshop {workshopOf(row)}</span>}
        </span>
        <span className="text-xs tabular-nums text-neutral-500">
          {fmtDateTime(row.submittedAt) || '—'}{row.submittedByName ? ` · ${row.submittedByName}` : ''}
        </span>
      </button>
    </li>
  );
}

/** Pre-open checks: a table above md, cards below (same shell as the assessment list). */
export default function PreopenList({ rows, loading, selectedId, onOpen }: PreopenListProps) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="bg-[var(--color-muted-bg)]">
            <tr>{COLUMNS.map((c) => <th key={c.label} scope="col" className={TH}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 6 }, (_, i) => <SkeletonRow key={`skeleton-${i}`} cols={COLUMNS.length} />)
              : rows.map((r) => <Row key={r.id} row={r} selected={r.id === selectedId} onOpen={onOpen} />)}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden" aria-label="Pre-open checks">
        {loading
          ? Array.from({ length: 3 }, (_, i) => <li key={`skeleton-${i}`}><SkeletonRow as="div" cols={3} /></li>)
          : rows.map((r) => <Card key={r.id} row={r} onOpen={onOpen} />)}
      </ul>
    </>
  );
}
