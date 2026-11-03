'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { ACTIONS_COL, PLATE_COL, PlateCell, RefCell, TD, TH, TruncCell, visibleColumns } from '@/components/ui/table';
import { cn, formatCurrency } from '@/lib/utils';
import { fmtDate } from '@/lib/format/date';
import QuotationRowActions, { type QuotationActionHandlers } from './QuotationRowActions';
import type { Quotation } from './types';

interface Column {
  key: string;
  label: string;
  className?: string;
  value?: (q: Quotation) => unknown;
  hideWhenEmpty?: boolean;
  render: (q: Quotation, actions: QuotationActionHandlers) => React.ReactNode;
}

// Width tiers so the table fits its card from 1024px up (sidebar = 240px):
// below xl the plate stacks under the customer and the item count under the
// total; below 1400px the WO# stacks under the ref.
const XL_COL = 'hidden xl:table-cell';
const WO_COL = 'hidden min-[1400px]:table-cell';

const COLUMNS: Column[] = [
  {
    key: 'ref', label: 'Ref', render: (q) => (
      <>
        <RefCell value={q.quotation_ref} className="font-semibold text-[var(--color-primary-accessible)]" />
        {q.wo_num && <span className="block whitespace-nowrap text-xs tabular-nums text-neutral-500 min-[1400px]:hidden">WO# {q.wo_num}</span>}
      </>
    ),
  },
  {
    key: 'customer', label: 'Customer', render: (q) => (
      <>
        <TruncCell text={q.customer_name} className="max-w-[9rem] font-medium text-neutral-700 xl:max-w-[10rem] 2xl:max-w-[16rem]" />
        {q.vehicle_regno && <span className="block xl:hidden"><PlateCell plate={q.vehicle_regno} className="text-xs" /></span>}
      </>
    ),
  },
  { key: 'vehicle', label: 'Vehicle', className: cn(PLATE_COL, XL_COL), value: (q) => q.vehicle_regno, hideWhenEmpty: true, render: (q) => <PlateCell plate={q.vehicle_regno} /> },
  { key: 'wo', label: 'WO#', className: WO_COL, value: (q) => q.wo_num, hideWhenEmpty: true, render: (q) => <RefCell value={q.wo_num || '—'} className="text-neutral-600" /> },
  { key: 'items', label: 'Items', className: cn('text-right', XL_COL), render: (q) => <span className="tabular-nums text-neutral-600">{q.item_count}</span> },
  {
    key: 'total', label: 'Total', className: 'text-right', render: (q) => (
      <>
        <span className="whitespace-nowrap font-semibold tabular-nums text-neutral-700">{formatCurrency(q.total_amount)}</span>
        <span className="block whitespace-nowrap text-xs tabular-nums text-neutral-500 xl:hidden">{q.item_count} {q.item_count === 1 ? 'item' : 'items'}</span>
      </>
    ),
  },
  { key: 'status', label: 'Status', render: (q) => <StatusBadge status={q.status} /> },
  { key: 'created', label: 'Created', render: (q) => <span className="whitespace-nowrap tabular-nums text-neutral-600">{fmtDate(q.created_at, '—')}</span> },
  { key: 'actions', label: 'Actions', className: ACTIONS_COL, render: (q, actions) => <QuotationRowActions quotation={q} {...actions} /> },
];

/** Desktop list: light header, one scroll container, one visible action per row. */
export default function QuotationsTable({ quotations, ...actions }: QuotationActionHandlers & { quotations: Quotation[] }) {
  const columns = visibleColumns(COLUMNS, quotations);
  return (
    <div className="crm-list-table card hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-100">
            {columns.map((col) => (
              <th key={col.key} scope="col" className={cn(TH, col.className)}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {quotations.map((q) => (
            <tr key={q.id} className="border-b border-neutral-50 transition-colors hover:bg-[var(--status-warning-bg)]/30">
              {columns.map((col) => (
                <td key={col.key} className={cn(TD, col.className)}>{col.render(q, actions)}</td>
              ))}
            </tr>
          ))}
          {quotations.length === 0 && (
            <tr><td colSpan={columns.length}>
              <EmptyState bare compact title="No quotations match the current filter" />
            </td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
