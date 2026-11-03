'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import SaveBar from '@/components/ui/SaveBar';
import Pagination from '@/components/ui/Pagination';
import QueryState from '@/components/ui/QueryState';
import SearchNoMatches from '@/components/ui/SearchNoMatches';
import { DEFAULT_PAGE_SIZE, PLATE_COL, paginate } from '@/components/ui/table';
import { fmtCount } from '@/lib/format/number';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import CreateVehicleModal from '../CreateVehicleModal';
import { cleanCce } from '../cceDisplay';
import FleetDataTable, { type DataColumn } from '../table/FleetDataTable';
import DataTableToolbar from '../table/DataTableToolbar';
import { hideableColumns, shownColumns as withoutHidden } from '../table/dataTableModel';
import { useHiddenColumns } from '../table/useHiddenColumns';
import { useTableUrl } from '../table/useTableUrl';
import GenericCellDisplay from './GenericCellDisplay';
import GenericEditableCell from './GenericEditableCell';
import GenericMobileCard from './GenericMobileCard';
import { filterRows, shownColumns, sortRows, type CellText } from './genericFleetRows';
import type { ColumnDef, GenericFleetTabConfig } from './genericFleetTypes';

type Row = Record<string, unknown>;
type SaveFn = (id: string, key: string, val: string) => void;

function useGenericRows(apiUrl: string, queryKey: string) {
  // Stable key reference so useStagedEdits' memoised callbacks don't churn each render.
  const stagedQueryKey = useMemo(() => [queryKey], [queryKey]);
  const query = useQuery({
    queryKey: stagedQueryKey,
    queryFn: async () => {
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error(`Request failed (HTTP ${res.status})`);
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
  return { query, allItems, staged };
}

/** Stable React key: the record id (legacy rows without one fall back to their content). */
function rowKey(row: Row): string {
  return row.id != null ? String(row.id) : JSON.stringify(row);
}

/** Config columns → DataTable columns: inline editor when editable, display otherwise. */
function toDataColumns(columns: ColumnDef[], onSave: SaveFn, canEdit: (f: string) => boolean): DataColumn<Row>[] {
  return columns.map((col) => ({
    key: col.key,
    label: col.label,
    sortKey: col.key,
    stack: col.stack,
    className: col.kind === 'plate' ? PLATE_COL : undefined,
    cell: (row: Row) => (col.editable && row.id
      ? <GenericEditableCell value={row[col.key]} column={col} rowId={String(row.id)} onSave={onSave} disabled={!canEdit(col.key)} />
      : <GenericCellDisplay column={col} value={row[col.key]} />),
  }));
}

/** Search → sort → page, plus the columns worth showing for this data. */
function useGenericView(items: Row[], columns: ColumnDef[], url: ReturnType<typeof useTableUrl>, cellText: CellText) {
  const sorted = useMemo(
    () => sortRows(filterRows(items, columns, url.search.query, cellText), url.sort.key, url.sort.dir),
    [items, columns, url.search.query, url.sort.key, url.sort.dir, cellText],
  );
  const visible = useMemo(() => shownColumns(columns, items), [columns, items]);
  return { sorted, visible, slice: paginate(sorted, url.page, DEFAULT_PAGE_SIZE) };
}

function EmptyAction({ config, onCreate }: { config: GenericFleetTabConfig; onCreate?: () => void }) {
  if (onCreate) return <Button variant="primary" size="sm" onClick={onCreate}>{config.createTitle ?? 'Create new'}</Button>;
  if (!config.emptyLink) return null;
  return <Link href={config.emptyLink.href} className="text-sm font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline">{config.emptyLink.label}</Link>;
}

interface GenericFleetTabProps extends GenericFleetTabConfig {
  /** Fleet tab id — names the export (`/api/fleet/export/{tabId}`). */
  tabId: string;
}

/** A spreadsheet-style Fleet register (LTA, VEP, OBU, …) on the shared fleet DataTable. */
export default function GenericFleetTab(props: GenericFleetTabProps) {
  const { tabId, apiUrl, queryKey, module, columns, noun, createFields, createTitle } = props;
  const editableFields = useEditableFields(module);
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);
  const { name } = usePeopleDirectory();
  const cellText = useMemo<CellText>(() => (col, v) => (col.kind === 'cce' ? name(cleanCce(v)) : String(v)), [name]);
  const url = useTableUrl(columns.map((c) => c.key));
  const [showCreate, setShowCreate] = useState(false);
  const { query, allItems, staged } = useGenericRows(apiUrl, queryKey);
  const cols = useHiddenColumns();
  const { sorted, visible, slice } = useGenericView(allItems, columns, url, cellText);
  const onCreate = createFields?.length ? () => setShowCreate(true) : undefined;
  const dataColumns = withoutHidden(toDataColumns(visible, staged.stage, canEdit), cols.hidden);
  const [one, many] = noun;

  return (
    <>
      <SaveBar count={staged.count} saving={staged.saving} error={staged.error} onSave={staged.save} onDiscard={staged.discard} />
      {allItems.length > 0 && (
        <DataTableToolbar
          search={{ value: url.search.input, onChange: url.search.onChange, onClear: url.search.clear, placeholder: 'Search…', label: `Search ${many}` }}
          count={url.search.query ? `${fmtCount(sorted.length, one, many)} of ${allItems.length.toLocaleString('en-SG')}` : fmtCount(allItems.length, one, many)}
          saving={staged.saving}
          exportItem={{ type: `fleet-${tabId}`, label: many.charAt(0).toUpperCase() + many.slice(1), path: `/api/fleet/export/${tabId}`, params: { q: url.search.query, sort: url.sort.key, dir: url.sort.key ? url.sort.dir : '' } }}
          exportRows={sorted.length}
          columns={{ columns: hideableColumns(visible), hidden: cols.hidden, onToggle: cols.toggle, onReset: cols.reset }}
          actions={onCreate && <Button variant="primary" size="sm" onClick={onCreate}>+ {createTitle ?? 'Create new'}</Button>}
        />
      )}
      <QueryState
        query={query}
        what={many}
        bare
        isEmpty={allItems.length === 0}
        empty={{ title: props.emptyTitle, description: props.emptyDescription, action: <EmptyAction config={props} onCreate={onCreate} /> }}
      >
        {sorted.length === 0 ? (
          <div className="p-4"><SearchNoMatches noun={many} query={url.search.input} onClear={url.search.clear} /></div>
        ) : (
          <>
            <FleetDataTable columns={dataColumns} rows={slice.rows} rowKey={rowKey} ariaLabel={many} sort={url.sort} onSort={url.onSort} />
            <div className="divide-y divide-neutral-100 md:hidden">
              {slice.rows.map((item) => (
                <GenericMobileCard key={rowKey(item)} item={item} columns={visible} onSave={item.id ? staged.stage : undefined} canEdit={canEdit} />
              ))}
            </div>
            <Pagination page={slice.page} pageCount={slice.pageCount} total={sorted.length} pageSize={DEFAULT_PAGE_SIZE} noun={one} onPage={url.setPage} />
          </>
        )}
      </QueryState>
      {createFields && (
        <CreateVehicleModal
          title={createTitle ?? 'Create new'}
          endpoint={apiUrl}
          fields={createFields}
          open={showCreate}
          onClose={() => setShowCreate(false)}
          onCreated={() => { void query.refetch(); }}
          size="lg"
        />
      )}
    </>
  );
}
