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

/* Presentational pieces of the Salespersons section: the inline add form,
 * the editable roster table, and the body that picks between
 * skeleton / empty / table. */

export function SalespersonAddForm({
  name,
  onNameChange,
  onSubmit,
  onCancel,
  mutation,
}: {
  name: string;
  onNameChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  mutation: SalespersonMutations['createMutation'];
}) {
  return (
    <form onSubmit={onSubmit} className="card p-4">
      <label htmlFor="salesperson-new" className="label-th block mb-1">New salesperson</label>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          id="salesperson-new"
          ref={(el) => { el?.focus(); }}
          type="text"
          value={name}
          onChange={(e) => onNameChange(e.target.value.toUpperCase())}
          placeholder="e.g. JANE TAN"
          maxLength={100}
          className="flex-1 min-w-0 h-9 rounded-lg border border-neutral-200 px-3 text-xs uppercase focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
        />
        <Button
          type="submit"
          variant="primary"
          disabled={mutation.isPending || name.trim().length === 0}
          loading={mutation.isPending}
        >
          {mutation.isPending ? 'Adding…' : 'Create'}
        </Button>
        <Button
          type="button"
          variant="command"
          onClick={onCancel}
          disabled={mutation.isPending}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface SalespersonsTableProps {
  rows: SalespersonRow[];
  editingId: number | null;
  editName: string;
  onEditNameChange: (value: string) => void;
  onStartEdit: (row: SalespersonRow) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: number) => void;
  updateMutation: SalespersonMutations['updateMutation'];
}

/** Roster table with inline rename and activate / deactivate actions. */
function SalespersonsTable({
  rows,
  editingId,
  editName,
  onEditNameChange,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  updateMutation,
}: SalespersonsTableProps) {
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
            {rows.map((row) => {
              const isEditing = editingId === row.id;
              return (
                <tr key={row.id} className="hover:bg-neutral-50/50">
                  <td className="px-4 py-2.5 font-semibold text-charcoal uppercase">
                    {isEditing ? (
                      <input
                        ref={(el) => { el?.focus(); }}
                        type="text"
                        value={editName}
                        onChange={(e) => onEditNameChange(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onSaveEdit(row.id);
                          if (e.key === 'Escape') onCancelEdit();
                        }}
                        maxLength={100}
                        aria-label={`Rename ${row.name}`}
                        className="h-8 w-full min-w-0 rounded-md border border-neutral-300 bg-white px-2.5 text-xs uppercase focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
                      />
                    ) : (
                      row.name
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={row.active ? 'success' : 'neutral'}
                      size="sm"
                    >
                      {row.active ? 'Active' : 'Inactive'}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-2.5 text-neutral-500 whitespace-nowrap">
                    {formatSalespersonDate(row.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      {isEditing ? (
                        <>
                          <Button
                            size="compact"
                            variant="primary"
                            onClick={() => onSaveEdit(row.id)}
                            disabled={updateMutation.isPending || editName.trim().length === 0}
                            loading={updateMutation.isPending && updateMutation.variables?.id === row.id}
                          >
                            Save
                          </Button>
                          <Button
                            size="compact"
                            variant="command"
                            onClick={onCancelEdit}
                            disabled={updateMutation.isPending}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="compact"
                            variant="command"
                            onClick={() => onStartEdit(row)}
                            disabled={updateMutation.isPending}
                          >
                            Edit
                          </Button>
                          {row.active ? (
                            <Button
                              size="compact"
                              variant="danger"
                              onClick={() =>
                                updateMutation.mutate({ id: row.id, payload: { active: false } })
                              }
                              disabled={updateMutation.isPending}
                            >
                              Deactivate
                            </Button>
                          ) : (
                            <Button
                              size="compact"
                              variant="command"
                              onClick={() =>
                                updateMutation.mutate({ id: row.id, payload: { active: true } })
                              }
                              disabled={updateMutation.isPending}
                            >
                              Reactivate
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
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
        description={rowCount === 0 ? 'Add one above to populate sales attribution.' : 'Try clearing the search.'}
      />
    );
  }

  return <SalespersonsTable rows={filteredRows} {...tableProps} />;
}
