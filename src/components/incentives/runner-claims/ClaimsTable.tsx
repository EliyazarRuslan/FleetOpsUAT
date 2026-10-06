'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import Button from '@/components/ui/Button';
import { formatCurrency } from '@/lib/utils';
import type { ClaimListRow } from './types';

/** Detail count plus an "amended ×N" marker once the figures were changed after filing. */
function DetailsCell({ row }: { row: ClaimListRow }) {
  return (
    <span className="font-mono text-sm text-neutral-800">
      {row.numDetails ?? '—'}
      {row.amendmentCount > 0 && (
        <span className="ml-1 text-3xs font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-primary-accessible)]">
          amended ×{row.amendmentCount}
        </span>
      )}
    </span>
  );
}

interface ClaimsTableProps {
  rows: ClaimListRow[];
  loading: boolean;
  onReview: (id: number) => void;
}

export default function ClaimsTable({ rows, loading, onReview }: ClaimsTableProps) {
  const columns: ResponsiveColumn<ClaimListRow>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      cell: (r) => (
        <div>
          <div className="font-mono text-sm font-bold text-neutral-800">{r.vehicleNumber ?? '—'}</div>
          <div className="text-xs text-neutral-500">{r.company ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'runner',
      header: 'CCR',
      cell: (r) => (
        <div className="text-sm">
          <div>{r.runnerName ?? '—'}</div>
          <div className="text-xs text-neutral-500">{r.ccrEmail ?? '—'}</div>
        </div>
      ),
      hideOnMd: true,
    },
    {
      key: 'detail',
      header: 'Detail #',
      cell: (r) => (
        <span className="font-mono text-xs text-neutral-600">{r.detailId ?? '—'}</span>
      ),
      hideOnMd: true,
    },
    {
      key: 'details',
      header: 'Details',
      cell: (r) => <DetailsCell row={r} />,
    },
    {
      key: 'total',
      header: 'Total',
      cell: (r) => (
        <span className="font-mono font-semibold text-neutral-800">
          {r.tripAllowanceTotal != null ? formatCurrency(r.tripAllowanceTotal) : '—'}
        </span>
      ),
    },
    {
      key: 'photos',
      header: 'Photos',
      cell: (r) => (
        <span className="inline-flex items-center gap-1 text-xs text-neutral-600">
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
          </svg>
          {r.photoCount}
        </span>
      ),
      hideOnMd: true,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusBadge status={r.approvalStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (r) => (
        <Button
          variant="ghost"
          size="compact"
          onClick={() => onReview(r.id)}
          aria-label={`Review claim #${r.id} · ${r.vehicleNumber ?? 'Unknown vehicle'}`}
        >
          Review
        </Button>
      ),
    },
  ];

  const mobileCard = (r: ClaimListRow) => (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono font-bold text-sm text-neutral-900">{r.vehicleNumber ?? '—'}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{r.company ?? '—'}</p>
          <p className="mt-0.5 text-2xs text-neutral-400">
            CCR: {r.runnerName ?? '—'} · {r.photoCount} photo{r.photoCount === 1 ? '' : 's'}
          </p>
        </div>
        <StatusBadge status={r.approvalStatus} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="flex items-baseline gap-2">
          <span className="font-mono text-sm font-bold text-neutral-900">
            {r.tripAllowanceTotal != null ? formatCurrency(r.tripAllowanceTotal) : '—'}
          </span>
          <DetailsCell row={r} />
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onReview(r.id)}
          aria-label={`Review claim #${r.id} · ${r.vehicleNumber ?? 'Unknown vehicle'}`}
        >
          Review
        </Button>
      </div>
    </div>
  );

  return (
    <ResponsiveTable<ClaimListRow>
      data={rows}
      columns={columns}
      rowKey={(r) => String(r.id)}
      mobileCard={mobileCard}
      loading={loading}
      emptyTitle="No runner claims"
      variant="list"
    />
  );
}
