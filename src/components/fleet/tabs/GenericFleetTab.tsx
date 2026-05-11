'use client';

import { useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';

interface ColumnDef {
  key: string;
  label: string;
  maxWidth?: string;
  editable?: boolean;
  type?: 'text' | 'number' | 'select';
  options?: string[];
  format?: (val: unknown) => string;
  badge?: (val: unknown) => { text: string; tone: StatusTone } | null;
}

interface GenericFleetTabProps {
  apiUrl: string;
  queryKey: string;
  columns: ColumnDef[];
  emptyTitle?: string;
  emptyDescription?: string;
}

// ── Inline Edit Cell ─────────────────────────────────────────────────
function EditableCell({
  value,
  column,
  rowId,
  onSave,
}: {
  value: unknown;
  column: ColumnDef;
  rowId: string;
  onSave: (id: string, key: string, val: string) => void;
}) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(String(value ?? ''));

  const commit = useCallback(() => {
    const trimmed = draft.trim();
    if (trimmed !== String(value ?? '').trim()) {
      onSave(rowId, column.key, trimmed);
    }
    setEditing(false);
  }, [draft, value, rowId, column.key, onSave]);

  const cancel = useCallback(() => {
    setDraft(String(value ?? ''));
    setEditing(false);
  }, [value]);

  if (!editing) {
    const display = column.format ? column.format(value) : String(value ?? '');
    return (
      <button
        type="button"
        className="interactive cursor-pointer rounded px-1 -mx-1 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 transition-colors min-w-[2rem] inline-block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => {
          setDraft(String(value ?? ''));
          setEditing(true);
        }}
        aria-label={`Edit ${column.label}`}
        title="Click to edit"
      >
        {display || <span className="text-neutral-300 italic">-</span>}
      </button>
    );
  }

  if (column.type === 'select' && column.options) {
    return (
      <select
        ref={(el) => { el?.focus(); }}
        value={draft}
        onChange={(e) => { setDraft(e.target.value); }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancel();
          if (e.key === 'Enter') commit();
        }}
        className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
      >
        <option value="">-</option>
        {column.options.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    );
  }

  return (
    <input
      ref={(el) => { el?.focus(); }}
      type={column.type === 'number' ? 'number' : 'text'}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancel();
        if (e.key === 'Enter') commit();
      }}
      className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
    />
  );
}

// ── Mobile Card with Expandable Detail ─────────────────────────────
function MobileCard({
  item,
  columns,
  onSave,
}: {
  item: Record<string, unknown>;
  columns: ColumnDef[];
  onSave?: (id: string, key: string, val: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  // First column is always the vehicle identifier
  const titleCol = columns[0];
  const titleValue = String(item[titleCol?.key] ?? '');

  // Find the first column that produces a badge for this item's value (status indicator)
  const statusCol = columns.find((col, idx) => idx > 0 && col.badge?.(item[col.key]));
  const statusBadge = statusCol ? statusCol.badge?.(item[statusCol.key]) : null;

  // All columns after the first (shown in expanded view)
  const detailCols = columns.slice(1);

  return (
    <div className="px-4 py-3">
      {/* Summary row — always visible */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="interactive flex w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal rounded"
      >
        <svg
          className={`h-3.5 w-3.5 shrink-0 text-neutral-400 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
            clipRule="evenodd"
          />
        </svg>
        <span className="font-bold text-charcoal text-sm truncate">{titleValue}</span>
        {statusBadge && (
          <StatusBadge tone={statusBadge.tone} size="sm" className="ml-auto shrink-0 rounded-md">
            {statusBadge.text}
          </StatusBadge>
        )}
      </button>

      {/* Expanded detail — all columns with inline editing */}
      {expanded && (
        <div className="mt-2 space-y-2 border-t border-neutral-100 pt-2">
          {detailCols.map((col) => {
            const val = item[col.key];
            const badge = col.badge?.(val);

            // Editable field
            if (col.editable && item.id && onSave) {
              return (
                <div key={col.key} className="flex items-start gap-2">
                  <span className="text-xs text-neutral-400 w-24 shrink-0 pt-0.5">
                    {col.label}
                    <span className="ml-0.5 text-amber-500" title="Editable">*</span>
                  </span>
                  <div className="flex-1 min-w-0">
                    <EditableCell value={val} column={col} rowId={String(item.id)} onSave={onSave} />
                  </div>
                </div>
              );
            }

            // Read-only field
            const text = col.format ? col.format(val) : String(val ?? '—');
            return (
              <div key={col.key} className="flex items-start gap-2 text-xs">
                <span className="text-neutral-400 w-24 shrink-0">{col.label}</span>
                <span className="text-neutral-700 flex-1 min-w-0">
                  {badge ? (
                    <StatusBadge tone={badge.tone} size="sm" className="rounded-md">
                      {badge.text}
                    </StatusBadge>
                  ) : (
                    text
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Main Component ───────────────────────────────────────────────────
export default function GenericFleetTab({ apiUrl, queryKey, columns, emptyTitle, emptyDescription }: GenericFleetTabProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: [queryKey],
    queryFn: async () => {
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      setSaving(id);
      const res = await fetch(apiUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [key]: value }),
      });
      if (!res.ok) throw new Error('Save failed');
      return res.json();
    },
    onMutate: async ({ id, key, value }) => {
      await queryClient.cancelQueries({ queryKey: [queryKey] });
      const prev = queryClient.getQueryData([queryKey]);
      queryClient.setQueryData([queryKey], (old: { data: Record<string, unknown>[] } | undefined) => {
        if (!old) return old;
        return {
          ...old,
          data: old.data.map((row) =>
            row.id === id ? { ...row, [key]: value } : row
          ),
        };
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData([queryKey], ctx.prev);
    },
    onSettled: () => {
      setSaving(null);
      queryClient.invalidateQueries({ queryKey: [queryKey] });
    },
  });

  const handleSave = useCallback(
    (id: string, key: string, value: string) => {
      mutation.mutate({ id, key, value });
    },
    [mutation],
  );

  const allItems: Record<string, unknown>[] = data?.data ?? [];
  const hasEditable = columns.some((c) => c.editable);

  // Filter by search
  const items = search.trim()
    ? allItems.filter((item) =>
        columns.some((col) => {
          const v = item[col.key];
          return v && String(v).toLowerCase().includes(search.toLowerCase());
        }),
      )
    : allItems;

  if (isLoading)
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner size="sm" />
      </div>
    );
  if (isError)
    return (
      <div className="p-4">
        <EmptyState tone="error" title="Failed to load" />
      </div>
    );
  if (allItems.length === 0)
    return (
      <div className="p-4">
        <EmptyState title={emptyTitle ?? 'No data'} description={emptyDescription} />
      </div>
    );

  return (
    <>
      {/* Search bar */}
      <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-2">
        <input
          type="text"
          placeholder="Search..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs outline-none focus:border-charcoal focus:ring-1 focus:ring-charcoal/20"
        />
        <span className="text-xs text-neutral-500 whitespace-nowrap">
          {items.length}{search ? ` / ${allItems.length}` : ''} records
          {saving && <span className="ml-2 text-amber-600">Saving…</span>}
        </span>
      </div>

      {/* Desktop table — gold list-page header band */}
      <div className="crm-list-table hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key} className="p-3 text-left label-th">
                  {col.label}
                  {col.editable && <span className="ml-1 text-amber-500" title="Editable">*</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {items.map((item, i) => (
              <tr key={String(item.id ?? i)} className="hover:bg-amber-50/30">
                {columns.map((col, j) => {
                  const raw = item[col.key];
                  const badge = col.badge?.(raw);

                  if (col.editable && item.id) {
                    return (
                      <td key={j} className="px-3 py-2 text-neutral-600">
                        <EditableCell
                          value={raw}
                          column={col}
                          rowId={String(item.id)}
                          onSave={handleSave}
                        />
                      </td>
                    );
                  }

                  const text = col.format ? col.format(raw) : String(raw ?? '—');
                  return (
                    <td
                      key={j}
                      className={`px-3 py-2.5 ${j === 0 ? 'font-bold text-charcoal' : 'text-neutral-600'} ${col.maxWidth ? 'truncate' : ''}`}
                      style={col.maxWidth ? { maxWidth: col.maxWidth } : undefined}
                    >
                      {badge ? (
                        <StatusBadge tone={badge.tone} size="sm" className="rounded-md">
                          {badge.text}
                        </StatusBadge>
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-neutral-100">
        {items.map((item, i) => (
          <MobileCard key={String(item.id ?? i)} item={item} columns={columns} onSave={item.id ? handleSave : undefined} />
        ))}
      </div>
    </>
  );
}
