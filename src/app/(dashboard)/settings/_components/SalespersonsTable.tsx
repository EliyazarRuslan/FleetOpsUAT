'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { TableRowSkeleton } from './skeletons';
import {
  formatSalespersonDate,
  type SalespersonMutations,
  type SalespersonRow,
} from './useSalespersons';

/* Presentational pieces of the Salespersons section: the roster table and
 * the body that picks between skeleton / empty / table. Add and rename open
 * the section's dialog. */

interface SalespersonsTableProps {
  rows: SalespersonRow[];
  /** Opens the rename dialog for a row. */
  onEdit: (row: SalespersonRow) => void;
  updateMutation: SalespersonMutations['updateMutation'];
}

/** Roster table with rename (dialog) and activate / deactivate actions. */
function SalespersonsTable({ rows, onEdit, updateMutation }: SalespersonsTableProps) {
  return (
    <div className="card overflow-hidden p-0">
      <div className="rt-scroll">
        <table className="crm-list-table w-full text-xs">
          <thead>
            <tr>
              <th className="px-4 py-3 text-left label-th">Name</th>
              <th className="px-4 py-3 text-left label-th w-28">Status</th>
              <th className="px-4 py-3 text-left label-th w-32">Created</th>
              <th className="px-4 py-3 text-right label-th w-48">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-neutral-50/50">
                {/* polish-allow:uppercase Show names in their stored case. */}
                <td className="px-4 py-2.5 font-semibold text-ink uppercase">{row.name}</td>
                <td className="px-4 py-2.5">
                  <StatusBadge tone={row.active ? 'success' : 'neutral'} size="sm">
                    {row.active ? 'Active' : 'Inactive'}
                  </StatusBadge>
                </td>
                <td className="px-4 py-2.5 text-neutral-500 whitespace-nowrap">
                  {formatSalespersonDate(row.createdAt)}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex justify-end gap-1.5">
                    <Button size="compact" variant="command" onClick={() => onEdit(row)} disabled={updateMutation.isPending}>
                      Edit
                    </Button>
                    <Button
                      size="compact"
                      variant={row.active ? 'danger' : 'command'}
                      onClick={() => updateMutation.mutate({ id: row.id, payload: { active: !row.active } })}
                      disabled={updateMutation.isPending}
                    >
                      {row.active ? 'Deactivate' : 'Reactivate'}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Section body: nothing while errored, skeleton on first load, empty /
 *  no-match state, otherwise the editable table. */
export function SalespersonsBody({
  errorMsg,
  showSkeleton,
  rowCount,
  filteredRows,
  ...tableProps
}: Omit<SalespersonsTableProps, 'rows'> & {
  errorMsg: string | null;
  showSkeleton: boolean;
  rowCount: number;
  filteredRows: SalespersonRow[];
}) {
  if (errorMsg) return null;

  if (showSkeleton) {
    return (
      <div className="card overflow-hidden p-0">
        <div aria-busy="true" aria-label="Loading salespersons">
          {Array.from({ length: 6 }).map((_, i) => (
            <TableRowSkeleton key={i} cols={4} />
          ))}
        </div>
      </div>
    );
  }

  if (filteredRows.length === 0) {
    return (
      <EmptyState
        title={rowCount === 0 ? 'No salespersons yet' : 'No salespersons match your search'}
        description={rowCount === 0 ? 'Use “New salesperson” to populate sales attribution.' : 'Try clearing the search.'}
      />
    );
  }

  return <SalespersonsTable rows={filteredRows} {...tableProps} />;
}
