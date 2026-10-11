'use client';

import { Fragment, useMemo, useState } from 'react';
import SortableTableHead from '@/components/ui/SortableTableHead';
import TablePager from '@/components/ui/TablePager';
import { PLATE_COL, TD, rowToggleProps, usePagedRows, visibleColumns } from '@/components/ui/table';
import { REGISTER_SECTIONS, type AccidentAction, type AccidentRegister } from '@/lib/accidentCases';
import AccidentGroupBand from './AccidentGroupBand';
import AccidentMobileList from './AccidentMobileList';
import AccidentRowDetail, { type AccidentRowDetailProps } from './AccidentRowDetail';
import { VehicleCell } from './AccidentCells';
import { buildColumns, type AccidentColumn } from './accidentColumns';
import { groupRows, hasSeveralGroups, nextSort, orderRows, type AccidentGroup, type SortState } from './accidentTableModel';
import type { AccidentRow, AccidentSave } from './types';

interface GroupedAccidentTableProps {
  rows: AccidentRow[];
  register: AccidentRegister;
  /** Changes when the result set changes (tab, search, filters) — sends paging back to page 1. */
  resetKey?: string;
  onSave?: AccidentSave;
  onAction?: (id: string, action: AccidentAction) => Promise<void>;
  /** Field-level edit grants — omit / always-true when not gating. */
  canEdit?: (field: string) => boolean;
  /** Action grants for the lifecycle buttons — omit / always-true when not gating. */
  canDo?: (action: string) => boolean;
}

type DetailProps = Omit<AccidentRowDetailProps, 'row'>;

const ALWAYS_EDITABLE = () => true;
const ALWAYS_PERMITTED = () => true;

function DesktopRow({ row, cols, expanded, onToggle, detail }: { row: AccidentRow; cols: AccidentColumn[]; expanded: boolean; onToggle: () => void; detail: DetailProps }) {
  return (
    <>
      <tr
        className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-charcoal ${expanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`}
        {...rowToggleProps(expanded, onToggle)}
      >
        <td className={`${TD} ${PLATE_COL}`}>
          <VehicleCell row={row} expanded={expanded} />
        </td>
        {cols.map((c) => (
          // Cells truncate their own text (TruncCell / capped editors), so the
          // columns can shrink to fit the card instead of forcing nowrap widths.
          <td key={c.key} className={`${TD} text-neutral-600 ${c.className ?? ''}`}>
            {c.render(row)}
          </td>
        ))}
      </tr>
      {expanded && (
        <tr>
          <td colSpan={cols.length + 1} className="p-0" onClick={(e) => e.stopPropagation()}>
            <AccidentRowDetail row={row} {...detail} />
          </td>
        </tr>
      )}
    </>
  );
}

interface DesktopTableProps {
  groups: AccidentGroup[];
  cols: AccidentColumn[];
  showBands: boolean;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
  expandedId: string | null;
  onToggleRow: (id: string) => void;
  sort: SortState | null;
  onSort: (field: keyof AccidentRow) => void;
  detail: DetailProps;
}

function DesktopTable({ groups, cols, showBands, collapsed, onToggleGroup, expandedId, onToggleRow, sort, onSort, detail }: DesktopTableProps) {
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
                {open &&
                  group.rows.map((r) => (
                    <DesktopRow key={r.id} row={r} cols={cols} expanded={expandedId === r.id} onToggle={() => onToggleRow(r.id)} detail={detail} />
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Accident register table: rows grouped by section (group bars only when the
 * result spans more than one section), sortable inside each group, paged at
 * 50, with all-empty columns hidden. Rows expand into the editable detail.
 */
export default function GroupedAccidentTable({ rows, register, resetKey = '', onSave, onAction, canEdit = ALWAYS_EDITABLE, canDo = ALWAYS_PERMITTED }: GroupedAccidentTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [sort, setSort] = useState<SortState | null>(null);

  const allCols = useMemo(() => buildColumns(register, onSave, canEdit), [register, onSave, canEdit]);
  const cols = useMemo(() => visibleColumns(allCols, rows), [allCols, rows]);
  const ordered = useMemo(() => orderRows(rows, sort, REGISTER_SECTIONS[register]), [rows, sort, register]);
  const paged = usePagedRows(ordered, `${register}|${resetKey}`);
  const groups = useMemo(() => groupRows(paged.rows, ordered), [paged.rows, ordered]);
  const showBands = hasSeveralGroups(rows);

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleRow = (id: string) => setExpandedId((prev) => (prev === id ? null : id));
  const detail: DetailProps = { onSave, onAction, canEdit, canDo };
  const shared = { groups, showBands, collapsed, onToggleGroup: toggleGroup, expandedId, onToggleRow: toggleRow, detail };

  return (
    <div className="card overflow-hidden">
      <DesktopTable {...shared} cols={cols} sort={sort} onSort={(field) => setSort((prev) => nextSort(prev, field))} />
      <AccidentMobileList {...shared} />
      <TablePager page={paged.page} pageCount={paged.pageCount} onPage={paged.setPage} total={paged.total} pageSize={paged.pageSize} label="cases" />
    </div>
  );
}
