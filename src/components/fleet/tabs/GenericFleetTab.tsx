'use client';

import { useState, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import SaveBar from '@/components/ui/SaveBar';
import SearchInput from '@/components/ui/SearchInput';
import TablePager from '@/components/ui/TablePager';
import { usePagedRows } from '@/components/ui/table';
import { useDebounced } from '@/hooks/useDebounced';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import GenericCreateForm from './GenericCreateForm';
import GenericFleetTable, { type SortDir } from './GenericFleetTable';
import GenericMobileCard from './GenericMobileCard';
import { filterRows, shownColumns, sortRows } from './genericFleetRows';
import type { GenericFleetTabConfig } from './genericFleetTypes';

type Row = Record<string, unknown>;

function useSort() {
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const onSort = useCallback((key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }, [sortKey]);
  return { sortKey, sortDir, onSort };
}

function useGenericRows(apiUrl: string, queryKey: string) {
  // Stable key reference so useStagedEdits' memoised callbacks don't churn each render.
  const stagedQueryKey = useMemo(() => [queryKey], [queryKey]);
  const query = useQuery({
    queryKey: stagedQueryKey,
    queryFn: async () => {
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });
  const staged = useStagedEdits({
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
      const data = old as { data: Row[] } | undefined;
      if (!data) return old;
      return { ...data, data: data.data.map((row) => (row.id === id ? { ...row, [field]: value } : row)) };
    },
  });
  useUnsavedGuard(staged.isDirty);
  const allItems: Row[] = useMemo(() => query.data?.data ?? [], [query.data]);
  return { ...query, allItems, staged };
}

function Toolbar({ search, onSearch, shown, total, filtered, saving, onCreate }: {
  search: string; onSearch: (v: string) => void; shown: number; total: number; filtered: boolean; saving: boolean; onCreate?: () => void;
}) {
  return (
    <div className="border-b border-neutral-100 px-4 py-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchInput aria-label="Search records" placeholder="Search…" value={search} onChange={(e) => onSearch(e.target.value)} className="sm:max-w-xs sm:flex-1" />
        <span className="whitespace-nowrap text-xs tabular-nums text-neutral-500 sm:ml-auto">
          {shown.toLocaleString('en-SG')}{filtered ? ` / ${total.toLocaleString('en-SG')}` : ''} records
          {saving && <span className="ml-2 text-amber-600">Saving…</span>}
        </span>
        {onCreate && <Button variant="primary" size="sm" onClick={onCreate}>+ Create new</Button>}
      </div>
    </div>
  );
}

export default function GenericFleetTab({ apiUrl, queryKey, module, columns, emptyTitle, emptyDescription, createFields, createTitle }: GenericFleetTabConfig) {
  const editableFields = useEditableFields(module);
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);
  const [search, setSearch] = useState('');
  // Client-side filter over up-to-thousands of rows with a follow-on sort —
  // debounced so fast typing doesn't recompute per keystroke.
  const debouncedSearch = useDebounced(search, 350);
  const { sortKey, sortDir, onSort } = useSort();
  const [showCreate, setShowCreate] = useState(false);
  const { isLoading, isError, allItems, staged } = useGenericRows(apiUrl, queryKey);
  const { stage: handleSave, save, discard, count, saving, error } = staged;

  const sorted = useMemo(
    () => sortRows(filterRows(allItems, columns, debouncedSearch), sortKey, sortDir),
    [allItems, columns, debouncedSearch, sortKey, sortDir],
  );
  const visibleCols = useMemo(() => shownColumns(columns, allItems), [columns, allItems]);
  const paged = usePagedRows(sorted, `${debouncedSearch}|${sortKey}|${sortDir}`);
  const canCreate = Boolean(createFields && createFields.length > 0);

  const saveBar = <SaveBar count={count} saving={saving} error={error} onSave={save} onDiscard={discard} />;
  if (isLoading) return <>{saveBar}<div className="flex items-center justify-center py-16"><Spinner size="sm" /></div></>;
  if (isError) return <>{saveBar}<div className="p-4"><EmptyState tone="error" title="Failed to load" /></div></>;
  if (allItems.length === 0) return <>{saveBar}<div className="p-4"><EmptyState title={emptyTitle ?? 'No data'} description={emptyDescription} /></div></>;

  return (
    <>
      {saveBar}
      <Toolbar
        search={search}
        onSearch={setSearch}
        shown={sorted.length}
        total={allItems.length}
        filtered={Boolean(debouncedSearch.trim())}
        saving={saving}
        onCreate={canCreate ? () => setShowCreate(true) : undefined}
      />
      <GenericFleetTable columns={visibleCols} items={paged.rows} sortKey={sortKey} sortDir={sortDir} onSort={onSort} onSave={handleSave} canEdit={canEdit} />
      <div className="divide-y divide-neutral-100 md:hidden">
        {paged.rows.map((item, i) => (
          <GenericMobileCard key={String(item.id ?? i)} item={item} columns={visibleCols} onSave={item.id ? handleSave : undefined} canEdit={canEdit} />
        ))}
      </div>
      <TablePager page={paged.page} pageCount={paged.pageCount} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} label="records" />
      {canCreate && createFields && (
        <Dialog isOpen={showCreate} onClose={() => setShowCreate(false)} variant="modal" size="lg" blockBackdropClose ariaLabel={createTitle ?? 'Create new'}>
          {showCreate && (
            <GenericCreateForm apiUrl={apiUrl} queryKey={queryKey} fields={createFields} title={createTitle ?? 'Create new'} onClose={() => setShowCreate(false)} />
          )}
        </Dialog>
      )}
    </>
  );
}
