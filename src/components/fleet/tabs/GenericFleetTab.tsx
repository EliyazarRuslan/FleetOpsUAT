'use client';

import { useState, useCallback, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import SaveBar from '@/components/ui/SaveBar';
import { toISODate } from '@/lib/dateField';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';

export interface CreateFieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date';
  required?: boolean;
  placeholder?: string;
}

interface ColumnDef {
  key: string;
  label: string;
  maxWidth?: string;
  editable?: boolean;
  type?: 'text' | 'number' | 'select' | 'date';
  options?: string[];
  format?: (val: unknown) => string;
  badge?: (val: unknown) => { text: string; tone: StatusTone } | null;
}

interface GenericFleetTabProps {
  apiUrl: string;
  queryKey: string;
  /** Permission module for field-level edit grants (RBAC deny-by-default). */
  module: string;
  columns: ColumnDef[];
  emptyTitle?: string;
  emptyDescription?: string;
  /** When set, renders a "Create New" button + modal that POSTs to apiUrl. */
  createFields?: CreateFieldDef[];
  createTitle?: string;
}

// ── Create New modal ─────────────────────────────────────────────────
function CreateForm({ apiUrl, queryKey, fields, title, onClose }: {
  apiUrl: string; queryKey: string; fields: CreateFieldDef[]; title: string; onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: async () => {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [queryKey] }); onClose(); },
  });

  const missingRequired = fields.some((f) => f.required && !(form[f.key] ?? '').trim());

  return (
    <form
      // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
      onSubmit={(e) => { e.preventDefault(); if (!missingRequired) create.mutate(); }}
      className="p-6 space-y-4 w-[min(92vw,34rem)]"
    >
      <h3 className="text-base font-semibold text-charcoal">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.required ? 'sm:col-span-2' : ''}>
            <label htmlFor={`create-${f.key}`} className="label-th block mb-1">
              {f.label}{f.required && <span className="ml-0.5 text-red-500">*</span>}
            </label>
            <input
              id={`create-${f.key}`}
              aria-label={f.label}
              type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}
              value={form[f.key] ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
              placeholder={f.placeholder}
              className="h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
            />
          </div>
        ))}
      </div>
      {create.isError && <p className="text-xs text-red-600">{create.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={create.isPending || missingRequired} loading={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  );
}

// ── Inline Edit Cell ─────────────────────────────────────────────────
function EditableCell({
  value,
  column,
  rowId,
  onSave,
  disabled = false,
}: {
  value: unknown;
  column: ColumnDef;
  rowId: string;
  onSave: (id: string, key: string, val: string) => void;
  disabled?: boolean;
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

  if (disabled) {
    const display = column.format ? column.format(value) : String(value ?? '');
    return (
      <span
        aria-label={`${column.label} (read-only)`}
        title="Your role has no edit permission for this field"
        className="cursor-not-allowed rounded px-1 -mx-1 min-w-[2rem] inline-block text-left text-neutral-500"
      >
        {display || <span className="text-neutral-300 italic">-</span>}
      </span>
    );
  }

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

  if (column.type === 'date') {
    return (
      <input
        ref={(el) => {
          if (!el) return;
          el.focus();
          try { el.showPicker?.(); } catch { /* showPicker needs a user gesture; focus suffices */ }
        }}
        type="date"
        aria-label={`Edit ${column.label}`}
        defaultValue={toISODate(value)}
        onChange={(e) => {
          const iso = e.target.value;
          if (iso !== toISODate(value)) onSave(rowId, column.key, iso);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
      />
    );
  }

  if (column.type === 'select' && column.options) {
    return (
      <select
        ref={(el) => { el?.focus(); }}
        aria-label={`Edit ${column.label}`}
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
      aria-label={`Edit ${column.label}`}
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
  canEdit,
}: {
  item: Record<string, unknown>;
  columns: ColumnDef[];
  onSave?: (id: string, key: string, val: string) => void;
  canEdit: (field: string) => boolean;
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
                    <EditableCell value={val} column={col} rowId={String(item.id)} onSave={onSave} disabled={!canEdit(col.key)} />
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
export default function GenericFleetTab({ apiUrl, queryKey, module, columns, emptyTitle, emptyDescription, createFields, createTitle }: GenericFleetTabProps) {
  const editableFields = useEditableFields(module);
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const PAGE_SIZE = 50;

  const handleSort = useCallback((key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }, [sortKey]);

  // Stable key reference so useStagedEdits' memoised callbacks don't churn each render.
  const stagedQueryKey = useMemo(() => [queryKey], [queryKey]);

  const { data, isLoading, isError } = useQuery({
    queryKey: stagedQueryKey,
    queryFn: async () => {
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const { stage: handleSave, save, discard, isDirty, count, saving } = useStagedEdits({
    queryKey: stagedQueryKey,
    patchRow: async (id, fields) => {
      const res = await fetch(apiUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...fields }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const data = old as { data: Record<string, unknown>[] } | undefined;
      if (!data) return old;
      return {
        ...data,
        data: data.data.map((row) =>
          row.id === id ? { ...row, [field]: value } : row
        ),
      };
    },
  });

  useUnsavedGuard(isDirty);

  const allItems: Record<string, unknown>[] = useMemo(() => data?.data ?? [], [data]);

  // Filter by search
  const filtered = useMemo(
    () =>
      search.trim()
        ? allItems.filter((item) =>
            columns.some((col) => {
              const v = item[col.key];
              return v && String(v).toLowerCase().includes(search.toLowerCase());
            }),
          )
        : allItems,
    [allItems, search, columns],
  );

  // Client-side sort (numeric when both values parse as numbers, else locale string)
  const sorted = useMemo(
    () =>
      sortKey
        ? filtered.toSorted((a, b) => {
            const av = a[sortKey];
            const bv = b[sortKey];
            const ae = av == null || av === '';
            const be = bv == null || bv === '';
            if (ae && be) return 0;
            if (ae) return 1; // empties last
            if (be) return -1;
            const an = Number(av);
            const bn = Number(bv);
            const cmp = !isNaN(an) && !isNaN(bn)
              ? an - bn
              : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
            return sortDir === 'asc' ? cmp : -cmp;
          })
        : filtered,
    [filtered, sortKey, sortDir],
  );

  // Paginate
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const items = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (isLoading)
    return (
      <>
        <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
        <div className="flex items-center justify-center py-16">
          <Spinner size="sm" />
        </div>
      </>
    );
  if (isError)
    return (
      <>
        <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
        <div className="p-4">
          <EmptyState tone="error" title="Failed to load" />
        </div>
      </>
    );
  if (allItems.length === 0)
    return (
      <>
        <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
        <div className="p-4">
          <EmptyState title={emptyTitle ?? 'No data'} description={emptyDescription} />
        </div>
      </>
    );

  return (
    <>
      <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
      {/* Search bar */}
      <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-2">
        <input
          type="text"
          aria-label="Search records"
          placeholder="Search..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="flex-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs outline-none focus:border-charcoal focus:ring-1 focus:ring-charcoal/20"
        />
        <span className="text-xs text-neutral-500 whitespace-nowrap">
          {sorted.length}{search ? ` / ${allItems.length}` : ''} records
          {saving && <span className="ml-2 text-amber-600">Saving…</span>}
        </span>
        {createFields && createFields.length > 0 && (
          <Button variant="primary" onClick={() => setShowCreate(true)}>+ Create New</Button>
        )}
      </div>

      {/* Desktop table — gold list-page header band */}
      <div className="crm-list-table hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              {columns.map((col) => {
                const active = sortKey === col.key;
                return (
                  <th key={col.key} className="p-0 text-left label-th">
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className="interactive flex w-full items-center gap-1 p-3 text-left hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                      aria-label={`Sort by ${col.label}`}
                    >
                      {col.label}
                      {col.editable && <span className="text-amber-500" title="Editable">*</span>}
                      <span className={`text-[10px] leading-none ${active ? 'text-amber-600' : 'text-neutral-300'}`}>
                        {active ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
                      </span>
                    </button>
                  </th>
                );
              })}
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
                          disabled={!canEdit(col.key)}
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
          <MobileCard key={String(item.id ?? i)} item={item} columns={columns} onSave={item.id ? handleSave : undefined} canEdit={canEdit} />
        ))}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
          <p className="text-xs text-neutral-500">
            {((safePage - 1) * PAGE_SIZE) + 1}–{Math.min(safePage * PAGE_SIZE, sorted.length)} of {sorted.length.toLocaleString()}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPage(() => Math.max(1, safePage - 1))} disabled={safePage === 1} className="interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">Prev</button>
            <span className="text-xs text-neutral-500">{safePage}/{totalPages}</span>
            <button type="button" onClick={() => setPage(() => Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages} className="interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">Next</button>
          </div>
        </div>
      )}

      {createFields && createFields.length > 0 && (
        <Dialog isOpen={showCreate} onClose={() => setShowCreate(false)} variant="modal" ariaLabel={createTitle ?? 'Create new'}>
          {showCreate && (
            <CreateForm apiUrl={apiUrl} queryKey={queryKey} fields={createFields} title={createTitle ?? 'Create New'} onClose={() => setShowCreate(false)} />
          )}
        </Dialog>
      )}
    </>
  );
}
