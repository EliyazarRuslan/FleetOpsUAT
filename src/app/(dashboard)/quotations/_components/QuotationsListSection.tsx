'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/utils';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { PlateCell, RefCell } from '@/components/ui/table';
import QuotationsTable from './QuotationsTable';
import QuotationRowActions, { type QuotationActionHandlers } from './QuotationRowActions';
import type { Quotation, QuotationsListPhase } from './types';

interface QuotationsListSectionProps extends QuotationActionHandlers {
  phase: QuotationsListPhase;
  slowLoad: boolean;
  loadError: string | null;
  quotations: Quotation[];
  canCreate: boolean;
  onRetry: () => void;
  onCreate: () => void;
}

function QuotationCard({ quotation: q, ...actions }: QuotationActionHandlers & { quotation: Quotation }) {
  return (
    <article className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <RefCell value={q.quotation_ref} className="text-sm font-semibold text-[var(--color-primary-accessible)]" />
          <p className="mt-0.5 truncate text-xs font-medium text-neutral-600" title={q.customer_name ?? undefined}>{q.customer_name || 'No customer'}</p>
        </div>
        <StatusBadge status={q.status} />
      </div>
      <div className="mt-2 flex items-center gap-3 text-xs text-neutral-500">
        <PlateCell plate={q.vehicle_regno} className="text-xs text-neutral-600" />
        {q.wo_num && <><span className="text-neutral-300">|</span><span className="tabular-nums">WO {q.wo_num}</span></>}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-sm font-semibold tabular-nums text-neutral-900">{formatCurrency(q.total_amount)}</span>
        <span className="text-xs tabular-nums text-neutral-500">{q.item_count} item{q.item_count !== 1 ? 's' : ''}</span>
      </div>
      <div className="mt-3 flex justify-end empty:hidden">
        <QuotationRowActions quotation={q} {...actions} />
      </div>
    </article>
  );
}

function QuotationCardList({ quotations, ...actions }: QuotationActionHandlers & { quotations: Quotation[] }) {
  return (
    <div className="space-y-3 md:hidden">
      {quotations.length === 0
        ? <EmptyState compact title="No quotations match the current filter" />
        : quotations.map((q) => <QuotationCard key={q.id} quotation={q} {...actions} />)}
    </div>
  );
}

function LoadingState({ slowLoad, onRetry }: { slowLoad: boolean; onRetry: () => void }) {
  return (
    <div className="space-y-3">
      <SkeletonTable rows={8} cols={9} />
      {slowLoad && (
        <div className="flex flex-col items-center gap-2 pt-2 text-center">
          <p className="text-xs text-neutral-500">Still loading…</p>
          <Button variant="command" size="sm" onClick={onRetry}>Retry</Button>
        </div>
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
  ...actions
}: QuotationsListSectionProps) {
  if (phase === 'loading') return <LoadingState slowLoad={slowLoad} onRetry={onRetry} />;
  if (phase === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load quotations"
        description={loadError ?? undefined}
        action={<Button variant="command" onClick={onRetry}>Retry</Button>}
      />
    );
  }
  if (phase === 'empty') {
    return (
      <EmptyState
        title="No quotations yet"
        description={canCreate ? 'Create your first quotation to get started.' : undefined}
        action={canCreate ? <Button onClick={onCreate}>New quotation</Button> : undefined}
      />
    );
  }
  return (
    <>
      <QuotationsTable quotations={quotations} {...actions} />
      <QuotationCardList quotations={quotations} {...actions} />
    </>
  );
}
