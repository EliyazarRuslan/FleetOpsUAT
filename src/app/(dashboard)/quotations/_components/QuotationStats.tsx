'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import { formatCurrency } from '@/lib/utils';

export interface QuotationStatsValues {
  total: number;
  pending: number;
  approved: number;
  totalValue: number;
}

const PENDING_NOTE = 'Includes legacy pending records';

/** Keyboard-reachable info icon; the note lives in the tooltip, not on the page. */
function PendingInfo() {
  return (
    <span
      role="img"
      tabIndex={0}
      title={PENDING_NOTE}
      aria-label={PENDING_NOTE}
      className="inline-flex rounded-full text-neutral-400 hover:text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
        <circle cx="12" cy="12" r="9" strokeWidth={2} />
        <path strokeLinecap="round" strokeWidth={2} d="M12 11v5M12 8h.01" />
      </svg>
    </span>
  );
}

/** Figures for the quotations on the current page; hidden when all zero. */
export default function QuotationStats({ stats }: { stats: QuotationStatsValues }) {
  return (
    <StatStrip
      items={[
        { label: 'Total', value: stats.total },
        { label: 'Pending approval', value: stats.pending, tone: 'warning', sub: <PendingInfo /> },
        { label: 'Approved', value: stats.approved, tone: 'success' },
        { label: 'Total value', value: formatCurrency(stats.totalValue) },
      ]}
    />
  );
}
