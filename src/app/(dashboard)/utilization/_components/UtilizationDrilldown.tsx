'use client';

import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import TablePager from '@/components/ui/TablePager';
import { PLATE_COL, PlateCell, TD, TH, TruncCell, usePagedRows, visibleColumns } from '@/components/ui/table';
import type { UtilizationVehicle } from '@/server/utilization';
import { Panel } from './UtilizationSections';
import { foStatus, PAGE_SIZE } from './utilization.helpers';

/* ── Adjustment drill-down — the audit trail for the uplift ───────────────── */
interface Column {
  key: string;
  label: string;
  className?: string;
  value?: (v: UtilizationVehicle) => unknown;
  hideWhenUniform?: boolean;
  hideWhenEmpty?: boolean;
  render: (v: UtilizationVehicle) => React.ReactNode;
}

const badge = (status: string | undefined) => (status ? <StatusBadge status={status} size="sm" /> : '—');

const ADJUSTMENT_COLUMNS: Column[] = [
  { key: 'plate', label: 'Vehicle', className: PLATE_COL, render: (v) => <PlateCell plate={v.plate} /> },
  { key: 'category', label: 'Category', render: (v) => badge(foStatus(v.foCategory)) },
  // Subgroup wraps; below xl the product stacks under it (see AdjustmentsTable)
  // so the table fits its card at a 1024px viewport.
  { key: 'subgroup', label: 'Subgroup', className: 'min-w-[9rem]', render: (v) => v.subgroup },
  {
    key: 'product', label: 'Product', className: 'hidden whitespace-nowrap text-neutral-500 xl:table-cell',
    value: (v) => v.product, hideWhenUniform: true, render: (v) => v.product,
  },
  { key: 'mxStatus', label: 'MX status', render: (v) => badge(v.mxStatus || undefined) },
  {
    key: 'covers', label: 'Covering', className: 'tabular-nums',
    value: (v) => v.covers, hideWhenEmpty: true, render: (v) => <TruncCell text={v.covers} />,
  },
];

function AdjustmentsTable({ adjustments }: { adjustments: UtilizationVehicle[] }) {
  const paged = usePagedRows(adjustments, String(adjustments.length), PAGE_SIZE);
  const columns = visibleColumns(ADJUSTMENT_COLUMNS, adjustments);
  // Product only shows as a column from xl; below that it stacks under the subgroup.
  const stackProduct = columns.some((c) => c.key === 'product');
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-[var(--color-warm-border)]">
            <tr>
              {columns.map((c) => <th key={c.key} scope="col" className={`${TH} ${c.className ?? ''}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {paged.rows.map((v) => (
              <tr key={v.plate} className="hover:bg-neutral-50/60">
                {columns.map((c) => (
                  <td key={c.key} className={`${TD} ${c.className ?? ''}`}>
                    {c.render(v)}
                    {c.key === 'subgroup' && stackProduct && <span className="block text-xs text-neutral-500 xl:hidden">{v.product}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePager page={paged.page} pageCount={paged.pageCount} onPage={paged.setPage} total={paged.total} pageSize={paged.pageSize} label="vehicles" />
    </>
  );
}

export function AdjustmentsPanel({ adjustments }: { adjustments: UtilizationVehicle[] }) {
  return (
    <Panel
      title={`FleetOps adjustments (${adjustments.length})`}
      sub="Vehicles MX reports as not hired but FleetOps has out with a customer: the exact uplift, plate by plate."
    >
      {adjustments.length === 0 ? (
        <EmptyState compact bare title="No replacement or short-term vehicles out right now" />
      ) : (
        <AdjustmentsTable adjustments={adjustments} />
      )}
    </Panel>
  );
}

/* ── Committed — reserved vehicles, deliberately outside the utilization % ── */
export function CommittedPanel({ committed }: { committed: UtilizationVehicle[] }) {
  if ((committed?.length ?? 0) === 0) return null;
  return (
    <Panel
      title={`Reserved vehicles (${committed.length})`}
      sub="Reserved for replacement or short term: held for a booking, not out. Never counted in the utilization percentage."
    >
      <ul className="flex flex-wrap gap-1.5">
        {committed.map((v) => (
          <li key={v.plate} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-neutral-100 px-2 py-1 text-sm">
            <PlateCell plate={v.plate} />
            <span className="text-neutral-500">{v.subgroup}</span>
            {v.covers && <span className="tabular-nums text-neutral-500">→ {v.covers}</span>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
