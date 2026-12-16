'use client';

export interface SortState<F> {
  field: F;
  dir: 1 | -1;
}

export interface SortableColumnDef<F> {
  key: string;
  label: string;
  className?: string;
  /** Row field this column sorts by; omit for unsortable columns. */
  sortField?: F;
}

interface SortableTableHeadProps<F> {
  sort: SortState<F> | null;
  columns: SortableColumnDef<F>[];
  onSort: (field: F) => void;
  /** Leading, always-sortable column (the register key, e.g. Vehicle). */
  lead: { label: string; field: F };
}

function ariaSort<F>(sort: SortState<F> | null, field: F): 'ascending' | 'descending' | undefined {
  return sort?.field === field ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined;
}

function SortButton<F>({ sort, field, label, onSort }: { sort: SortState<F> | null; field: F; label: string; onSort: (field: F) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`dashboard-touch group inline-flex items-center gap-1 rounded-sm transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${sort?.field === field ? 'text-ink' : ''}`}
      title={`Sort by ${label}`}
    >
      {label}
      <span aria-hidden className={`text-xs leading-none transition-opacity ${sort?.field === field ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}>
        {sort?.field === field && sort.dir === -1 ? '▼' : '▲'}
      </span>
    </button>
  );
}

/**
 * `<thead>` for the grouped register tables (accidents, availability): a lead
 * column plus data-driven columns, each sortable via `label-th` buttons that
 * expose `aria-sort` on the active column.
 */
export default function SortableTableHead<F>({ sort, columns, onSort, lead }: SortableTableHeadProps<F>) {
  return (
    <thead>
      <tr>
        <th className="label-th p-3 text-left" aria-sort={ariaSort(sort, lead.field)}>
          <SortButton sort={sort} field={lead.field} label={lead.label} onSort={onSort} />
        </th>
        {columns.map((c) => (
          <th
            key={c.key}
            className={`label-th p-3 text-left ${c.className ?? ''}`}
            aria-sort={c.sortField ? ariaSort(sort, c.sortField) : undefined}
          >
            {c.sortField ? (
              <SortButton sort={sort} field={c.sortField} label={c.label} onSort={onSort} />
            ) : (
              c.label
            )}
          </th>
        ))}
      </tr>
    </thead>
  );
}
