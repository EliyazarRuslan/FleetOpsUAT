'use client';

import { fmtDateTime } from '@/lib/format/date';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Pagination from '@/components/ui/Pagination';
import SkeletonRow from '@/components/ui/SkeletonRow';
import { PLATE_COL, PlateCell, TruncCell, RowOpenButton, TD, TH, rowClickProps } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useVehicleChecks } from '../_lib/api';
import type { ChecksFilters } from '../_lib/urlState';
import type { VehicleCheckRow } from '../_lib/types';
import { ComparisonCell, DamageSummary, RoleBadge, SentCell } from './CheckCells';

interface ChecksResultsProps {
  filters: ChecksFilters;
  selectedId: string | null;
  onPage: (page: number) => void;
  onOpen: (id: string) => void;
}

/** Agreement + inspector fold away below lg so the 768 px table fits without scrolling. */
const WIDE = 'hidden lg:table-cell';
const COLUMNS = [
  { label: 'Captured (device time)' }, { label: 'Plate' }, { label: 'Type' }, { label: 'Agreement', className: WIDE },
  { label: 'Inspector', className: WIDE }, { label: 'Damage' }, { label: 'Fuel · km' }, { label: 'Customer copy' },
] as const;

function Row({ row, selected, onOpen }: { row: VehicleCheckRow; selected: boolean; onOpen: (id: string) => void }) {
  return (
    <tr
      className={cn('cursor-pointer border-t border-[var(--color-warm-border)] transition-colors hover:bg-[var(--color-muted-bg)]', selected && 'bg-[var(--color-primary-50)]')}
      {...rowClickProps(() => onOpen(row.conditionId))}
    >
      <td className={cn(TD, 'whitespace-nowrap text-xs tabular-nums text-neutral-600')}>{fmtDateTime(row.capturedAt) || '—'}</td>
      <td className={cn(TD, PLATE_COL)}>
        <RowOpenButton onOpen={() => onOpen(row.conditionId)} label={`${row.plate} check`}>
          <PlateCell plate={row.plate} />
        </RowOpenButton>
      </td>
      <td className={TD}><RoleBadge role={row.role} /></td>
      <td className={cn(TD, WIDE, 'whitespace-nowrap text-xs tabular-nums text-neutral-600')}>{row.agreementNo ?? '—'}</td>
      <td className={cn(TD, WIDE, 'max-w-[10rem] text-sm text-neutral-600')}><TruncCell text={row.inspector} className="max-w-[10rem]" /></td>
      <td className={TD}><DamageSummary row={row} /></td>
      <td className={TD}><ComparisonCell row={row} /></td>
      <td className={TD}><SentCell sentAt={row.sentAt} /></td>
    </tr>
  );
}

/** Under md: one stacked card per check (same fields, same open action). */
function Card({ row, onOpen }: { row: VehicleCheckRow; onOpen: (id: string) => void }) {
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => onOpen(row.conditionId)}
        className="interactive dashboard-touch flex w-full flex-col gap-2 border-t border-[var(--color-warm-border)] px-4 py-3 text-left hover:bg-[var(--color-muted-bg)]"
      >
        <span className="flex items-center justify-between gap-3">
          <PlateCell plate={row.plate} />
          <RoleBadge role={row.role} />
        </span>
        <span className="text-xs tabular-nums text-neutral-500">
          {fmtDateTime(row.capturedAt) || '—'}{row.inspector ? ` · ${row.inspector}` : ''}
        </span>
        <DamageSummary row={row} />
        <span className="flex items-center justify-between gap-3">
          <ComparisonCell row={row} />
          <SentCell sentAt={row.sentAt} />
        </span>
      </button>
    </li>
  );
}

export default function ChecksResults({ filters, selectedId, onPage, onOpen }: ChecksResultsProps) {
  const { data, isLoading, isError, error, refetch } = useVehicleChecks(filters);

  if (isError && !data) return <ErrorState what="vehicle checks" error={error} onRetry={refetch} />;
  if (!isLoading && data && data.rows.length === 0) {
    return (
      <EmptyState
        title="No vehicle checks found"
        description="Checks appear here once a CCR captures the vehicle's condition on a voucher. Try widening the dates or clearing filters."
      />
    );
  }
  const rows = data?.rows ?? [];
  const pageCount = data ? Math.ceil(data.total / data.pageSize) : 0;

  return (
    <section aria-label="Vehicle checks" aria-busy={isLoading} className="overflow-hidden">
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="bg-[var(--color-muted-bg)]">
            <tr>{COLUMNS.map((c) => <th key={c.label} scope="col" className={cn(TH, 'className' in c && c.className)}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {isLoading && !data
              ? Array.from({ length: 8 }, (_, i) => <SkeletonRow key={i} cols={COLUMNS.length} />)
              : rows.map((r) => <Row key={r.conditionId} row={r} selected={r.conditionId === selectedId} onOpen={onOpen} />)}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden">
        {isLoading && !data
          ? Array.from({ length: 4 }, (_, i) => <li key={i}><SkeletonRow as="div" cols={3} /></li>)
          : rows.map((r) => <Card key={r.conditionId} row={r} onOpen={onOpen} />)}
      </ul>
      {data && (
        <Pagination page={filters.page} pageCount={pageCount} onPage={onPage} total={data.total} pageSize={data.pageSize} noun="check" />
      )}
    </section>
  );
}
