'use client';

import { Fragment, useMemo, useState } from 'react';
import SortableTableHead from '@/components/ui/SortableTableHead';
import TablePager from '@/components/ui/TablePager';
import { DEFAULT_PAGE_SIZE, PLATE_COL, TD, paginate, rowClickProps, visibleColumns } from '@/components/ui/table';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { REGISTER_SECTIONS, type AccidentRegister } from '@/lib/accidentCases';
import AccidentCaseDrawer from './AccidentCaseDrawer';
import AccidentGroupBand from './AccidentGroupBand';
import AccidentMobileList from './AccidentMobileList';
import { VehicleCell } from './AccidentCells';
import { buildColumns, type AccidentColumn } from './accidentColumns';
import { groupRows, hasSeveralGroups, nextSort, orderRows, type AccidentGroup, type SortState } from './accidentTableModel';
import type { AccidentPatch } from './useAccidentEdits';
import type { AccidentActionRunner } from './useAccidentLifecycle';
import type { AccidentRow, AccidentSave } from './types';


interface GroupedAccidentTableProps {
  rows: AccidentRow[];
  register: AccidentRegister;
  /** 1-based page (the page keeps it in the URL and resets it when filters change). */
  page: number;
  onPage: (page: number) => void;
  /** Staged inline table edits (flushed by the page's SaveBar). */
  onSave?: AccidentSave;
  /** Case drawer Save: one PATCH with the changed fields. */
  onPatch: AccidentPatch;
  onAction?: AccidentActionRunner;
  /** Field-level edit grants — omit / always-true when not gating. */
  canEdit?: (field: string) => boolean;
  /** Action grants for the lifecycle buttons — omit / always-true when not gating. */
  canDo?: (action: string) => boolean;
}

const ALWAYS = () => true;

function DesktopRow({ row, cols, selected, onOpen }: { row: AccidentRow; cols: AccidentColumn[]; selected: boolean; onOpen: () => void }) {
  return (
    <tr className={`cursor-pointer transition-colors ${selected ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-[var(--status-warning-bg)]/30'}`} {...rowClickProps(onOpen)}>
      <td className={`${TD} ${PLATE_COL}`}>
        <VehicleCell row={row} onOpen={onOpen} />
      </td>
      {cols.map((c) => (
        // Cells truncate their own text (TruncCell / capped editors), so the
        // columns can shrink to fit the card instead of forcing nowrap widths.
        <td key={c.key} className={`${TD} text-neutral-600 ${c.className ?? ''}`}>
          {c.render(row)}
        </td>
      ))}
    </tr>
  );
}

interface DesktopTableProps {
  groups: AccidentGroup[];
  cols: AccidentColumn[];
  showBands: boolean;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
  selectedId: string | null;
  onOpenRow: (id: string) => void;
  sort: SortState | null;
  onSort: (field: keyof AccidentRow) => void;
}

function DesktopTable({ groups, cols, showBands, collapsed, onToggleGroup, selectedId, onOpenRow, sort, onSort }: DesktopTableProps) {
  return (
    <div className="crm-list-table rt-scroll hidden md:block">
      <table className="w-full text-sm">
        <SortableTableHead sort={sort} columns={cols} onSort={onSort} lead={{ label: 'Vehicle', field: 'vehicleNo' }} />
        <tbody className="divide-y divide-neutral-100">
          {groups.map((group) => {
            const open = !showBands || !collapsed.has(group.key);
            return (
              <Fragment key={group.key}>
                {showBands && (
                  <tr>
                    <td colSpan={cols.length + 1} className="p-0">
                      <AccidentGroupBand group={group} open={open} onToggle={() => onToggleGroup(group.key)} />
                    </td>
                  </tr>
                )}
                {open && group.rows.map((r) => (
                  <DesktopRow key={r.id} row={r} cols={cols} selected={selectedId === r.id} onOpen={() => onOpenRow(r.id)} />
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function useCollapsedGroups() {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return [collapsed, toggle] as const;
}

/**
 * Accident register table: rows grouped by section (group bars only when the
 * result spans more than one section), sortable inside each group, paged at
 * 50, with all-empty columns hidden. A row opens the case drawer.
 */
export default function GroupedAccidentTable({ rows, register, page, onPage, onSave, onPatch, onAction, canEdit = ALWAYS, canDo = ALWAYS }: GroupedAccidentTableProps) {
  // Looked up from the live rows, so the drawer closes once a case leaves this view.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsed, toggleGroup] = useCollapsedGroups();
  const [sort, setSort] = useState<SortState | null>(null);
  const { name: personName } = usePeopleDirectory();

  const allCols = useMemo(() => buildColumns(register, onSave, canEdit, personName), [register, onSave, canEdit, personName]);
  const cols = useMemo(() => visibleColumns(allCols, rows), [allCols, rows]);
  const ordered = useMemo(() => orderRows(rows, sort, REGISTER_SECTIONS[register]), [rows, sort, register]);
  const paged = paginate(ordered, page, DEFAULT_PAGE_SIZE);
  const groups = useMemo(() => groupRows(paged.rows, ordered), [paged.rows, ordered]);
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const shared = { groups, showBands: hasSeveralGroups(rows), collapsed, onToggleGroup: toggleGroup, selectedId, onOpenRow: setSelectedId };

  return (
    <div className="card overflow-hidden">
      <DesktopTable {...shared} cols={cols} sort={sort} onSort={(field) => setSort((prev) => nextSort(prev, field))} />
      <AccidentMobileList {...shared} personName={personName} />
      <TablePager page={paged.page} pageCount={paged.pageCount} onPage={onPage} total={ordered.length} pageSize={DEFAULT_PAGE_SIZE} label="cases" />
      <AccidentCaseDrawer row={selected} onClose={() => setSelectedId(null)} onPatch={onPatch} onAction={onAction} canEdit={canEdit} canDo={canDo} />
    </div>
  );
}
