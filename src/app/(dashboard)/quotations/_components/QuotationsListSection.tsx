'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { formatCurrency, formatDate } from '@/lib/utils';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { isPendingStatus, notPermitted, type Quotation, type QuotationsListPhase } from './types';

type CanDo = (action: string) => boolean;

interface RowActions {
  canDo: CanDo;
  onApprove: (id: number) => void;
  onReject: (id: number) => void;
}

interface QuotationsListSectionProps extends RowActions {
  phase: QuotationsListPhase;
  slowLoad: boolean;
  loadError: string | null;
  quotations: Quotation[];
  canCreate: boolean;
  onRetry: () => void;
  onCreate: () => void;
}

const ACTION_SIZE = { row: 'compact', card: 'sm' } as const;
const APPROVE_CLS = {
  row: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-border)]',
  card: 'flex-1 bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-border)]',
} as const;
const REJECT_CLS = {
  row: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]',
  card: 'flex-1 bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]',
} as const;

/** Approve / Reject pair; `layout` picks the table-row or mobile-card sizing. */
function ApproveRejectButtons({ id, layout, canDo, onApprove, onReject }: RowActions & { id: number; layout: 'row' | 'card' }) {
  return (
    <>
      <Button variant="ghost" size={ACTION_SIZE[layout]} onClick={() => onApprove(id)}
        disabled={!canDo('approve')} title={notPermitted(canDo('approve'))}
        className={APPROVE_CLS[layout]}>
        Approve
      </Button>
      <Button variant="ghost" size={ACTION_SIZE[layout]} onClick={() => onReject(id)}
        disabled={!canDo('reject')} title={notPermitted(canDo('reject'))}
        className={REJECT_CLS[layout]}>
        Reject
      </Button>
    </>
  );
}

const COLUMNS = ['Ref', 'Customer', 'Vehicle', 'WO#', 'Items', 'Total', 'Status', 'Created', 'Actions'];

function QuotationsTable({ quotations, ...actions }: RowActions & { quotations: Quotation[] }) {
  return (
    <div className="crm-list-table card hidden md:block overflow-visible">
      <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-100">
            {COLUMNS.map((col) => (
              <th key={col} className="label-th px-4 py-3 text-left">{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {quotations.map(q => (
            <tr key={q.id} className="border-b border-neutral-50 hover:bg-[var(--status-warning-bg)]/30 transition-colors">
              <td className="px-4 py-3 font-bold text-[var(--color-primary-accessible)]">{q.quotation_ref}</td>
              <td className="px-4 py-3 text-neutral-700 font-medium">{q.customer_name || '-'}</td>
              <td className="px-4 py-3 text-neutral-600">{q.vehicle_regno || '-'}</td>
              <td className="px-4 py-3 text-neutral-600 font-mono text-xs">{q.wo_num || '-'}</td>
              <td className="px-4 py-3 text-neutral-600 text-center">{q.item_count}</td>
              <td className="px-4 py-3 text-neutral-700 font-semibold">{formatCurrency(q.total_amount)}</td>
              <td className="px-4 py-3"><StatusBadge status={q.status.toUpperCase()} /></td>
              <td className="px-4 py-3 text-neutral-600 font-mono text-xs">{formatDate(q.created_at)}</td>
              <td className="px-4 py-3">
                <div className="flex gap-1.5">
                  {isPendingStatus(q.status) && (
                    <ApproveRejectButtons id={q.id} layout="row" {...actions} />
                  )}
                </div>
              </td>
            </tr>
          ))}
          {quotations.length === 0 && (
            <tr><td colSpan={9}>
              <EmptyState bare title="No quotations match the current filters" />
            </td></tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function QuotationCardList({ quotations, ...actions }: RowActions & { quotations: Quotation[] }) {
  return (
    <div className="md:hidden space-y-3">
      {quotations.length === 0 ? (
        <EmptyState title="No quotations match the current filters" />
      ) : (
        quotations.map(q => (
          <div key={q.id} className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-[var(--color-primary-accessible)] text-sm">{q.quotation_ref}</p>
                <p className="text-xs font-medium text-neutral-600 mt-0.5">{q.customer_name || 'No customer'}</p>
              </div>
              <StatusBadge status={q.status.toUpperCase()} />
            </div>
            <div className="mt-2 flex items-center gap-3 text-xs font-medium text-neutral-500">
              <span>{q.vehicle_regno || '-'}</span>
              {q.wo_num && <><span className="text-neutral-300">|</span><span>WO: {q.wo_num}</span></>}
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-sm font-bold text-ink">{formatCurrency(q.total_amount)}</span>
              <span className="text-xs text-neutral-400">{q.item_count} item{q.item_count !== 1 ? 's' : ''}</span>
            </div>
            {isPendingStatus(q.status) && (
              <div className="mt-3 flex gap-2 border-t border-neutral-100 pt-3">
                <ApproveRejectButtons id={q.id} layout="card" {...actions} />
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

/** Loading → error → first-run empty → desktop table + mobile cards. */
export default function QuotationsListSection({
  phase,
  slowLoad,
  loadError,
  quotations,
  canCreate,
  onRetry,
  onCreate,
  canDo,
  onApprove,
  onReject,
}: QuotationsListSectionProps) {
  if (phase === 'loading') {
    return (
      <div className="space-y-3">
        <SkeletonTable rows={8} cols={9} />
        {slowLoad && (
          <div className="flex flex-col items-center gap-2 pt-2 text-center">
            <p className="text-xs text-neutral-500">Still loading…</p>
            <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
          </div>
        )}
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load quotations"
        description={loadError ?? undefined}
        action={<Button variant="secondary" onClick={onRetry}>Retry</Button>}
      />
    );
  }
  if (phase === 'empty') {
    return (
      <EmptyState
        title="No quotations yet"
        description="Create your first quotation to get started."
        action={canCreate ? <Button onClick={onCreate}>+ New Quotation</Button> : undefined}
      />
    );
  }
  return (
    <>
      {/* Desktop table — gold list-page header band */}
      <QuotationsTable quotations={quotations} canDo={canDo} onApprove={onApprove} onReject={onReject} />

      {/* Mobile: card list */}
      <QuotationCardList quotations={quotations} canDo={canDo} onApprove={onApprove} onReject={onReject} />
    </>
  );
}
