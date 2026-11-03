'use client';

import ResizableTh from '@/components/table-views/ResizableTh';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import type { ChainSummary } from '@/lib/replacementChain';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob, GhostJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { ariaSortOf, type SortColumn, type SortState } from '../../_lib/sortJobs';
import SortableTh, { SortHeaderButton } from '../SortableTh';
import NewJobForm from '../NewJobForm';
import SlotJobRow from './SlotJobRow';
import RunOrderTh from '../run-order/RunOrderTh';
import { withGrip } from '../run-order/withGrip';
import type { SlotReorderApi } from '../../_lib/useSlotReorder';
import { SLOT_COLUMNS, slotColumnClass, type SlotColumn, type SlotTableLayout } from './slotColumns';

/**
 * Essential view hides Company, Workshop, Address, Remarks, Veh repl remarks.
 * It also fits the card from a 1024px viewport (sidebar = 240px): CCR/SRT
 * shows from xl, Repl. vehicle from 1400px and Job time from 2xl (stacked
 * under the Job PIC below that). The expanded row and "All columns" carry
 * every hidden value.
 *
 * Counted from the END of the row (nth-last-child) so the optional leading
 * run-order column of the timed slots never shifts which cells hide. Every
 * full-width row (ghosts included) therefore carries one cell per column.
 */
const ESSENTIAL_HIDE = [
  '[&>thead>tr>:nth-last-child(11)]:hidden [&>tbody>tr>:nth-last-child(11)]:hidden [&>thead>tr>:nth-last-child(9)]:hidden [&>tbody>tr>:nth-last-child(9)]:hidden [&>thead>tr>:nth-last-child(7)]:hidden [&>tbody>tr>:nth-last-child(7)]:hidden [&>thead>tr>:nth-last-child(4)]:hidden [&>tbody>tr>:nth-last-child(4)]:hidden [&>thead>tr>:nth-last-child(3)]:hidden [&>tbody>tr>:nth-last-child(3)]:hidden',
  'max-xl:[&>thead>tr>:nth-last-child(8)]:hidden max-xl:[&>tbody>tr>:nth-last-child(8)]:hidden',
  'max-[1399px]:[&>thead>tr>:nth-last-child(5)]:hidden max-[1399px]:[&>tbody>tr>:nth-last-child(5)]:hidden',
  'max-2xl:[&>thead>tr>:nth-last-child(6)]:hidden max-2xl:[&>tbody>tr>:nth-last-child(6)]:hidden',
].join(' ');
/** All-columns view shows the Job time column, so its stacked copy hides. */
const ALL_COLUMNS = '[&_[data-essential-stack]]:hidden';

export interface SlotDesktopTableProps {
  slotKey: string;
  slotLabel: string;
  maxSlots?: number;
  date: string;
  rows: DetailingJob[];
  jobCount: number;
  ghosts: GhostJob[];
  allColumns: boolean;
  sort: SortState | null;
  onSort: (column: SortColumn) => void;
  adding: boolean;
  onCloseAdding: () => void;
  onCreated: () => void;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  needsYouFilter: NeedsYouCategory | null;
  chains: Map<string, ChainSummary>;
  onEdit: (job: DetailingJob) => void;
  onAssign: (job: DetailingJob) => void;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  /** Timed slots + Breakdown: drag-to-reorder state; null hides the run-order column. */
  reorder: SlotReorderApi | null;
  /** Standard (adaptive) or a saved view's columns, order and widths. */
  layout: SlotTableLayout;
}

/** Read-only tombstone for a job carried forward out of this slot. */
function GhostRow({ ghost: g, runOrder, layout }: { ghost: GhostJob; runOrder: boolean; layout: SlotTableLayout }) {
  return (
    <tr className="bg-neutral-50/70 text-sm text-neutral-400">
      {runOrder && <td className="px-3 py-2" />}
      {layout.keys.map((key) => {
        const col = SLOT_COLUMNS[key];
        return <td key={key} className={`px-3 py-2 ${slotColumnClass(col, layout)}`}>{col.ghost(g)}</td>;
      })}
    </tr>
  );
}

interface HeadProps {
  col: SlotColumn;
  layout: SlotTableLayout;
  tableWidth: number;
  sort: SortState | null;
  onSort: (column: SortColumn) => void;
}

/** One header cell: production's sortable th, or a resizable one for a saved view. */
function HeadCell({ col, layout, tableWidth, sort, onSort }: HeadProps) {
  const view = layout.resolved.get(col.key);
  const cls = slotColumnClass(col, layout);
  if (view) {
    return (
      <ResizableTh
        column={view}
        tableWidth={tableWidth}
        onResize={layout.onResize}
        onResetWidth={layout.onResetWidth}
        ariaSort={col.sort ? ariaSortOf(sort, col.sort) : undefined}
        className={col.sort ? `label-th whitespace-nowrap p-0 text-left ${cls}` : `label-th relative p-3 text-right ${layout.fixed ? '' : 'w-8'} ${cls}`}
      >
        {col.sort ? <SortHeaderButton column={col.sort} label={col.label} sort={sort} onSort={onSort} /> : <span className="sr-only">{col.label}</span>}
      </ResizableTh>
    );
  }
  if (!col.sort) return <th className="label-th relative w-8 p-3 text-right"><span className="sr-only">{col.label}</span></th>;
  return <SortableTh column={col.sort} label={col.label} sort={sort} onSort={onSort} className={cls} />;
}

/** Handle cell + drag preview for one row, or undefined without a run order. */
function rowReorder(reorder: SlotReorderApi | null, job: DetailingJob, index: number) {
  return reorder ? withGrip(reorder, reorder.row(job, index), s(job.vehicleNumber)) : undefined;
}

/** The md+ slot table: sortable light header, job rows, ghosts. */
export default function SlotDesktopTable(props: SlotDesktopTableProps) {
  const { slotKey, slotLabel, maxSlots, date, rows, jobCount, ghosts, allColumns, sort, onSort, adding, onCloseAdding, onCreated, expandedId, setExpandedId, needsYouFilter, chains, onEdit, onAssign, handleSave, setSendTarget, reorder, layout } = props;
  const getFresh = useFreshRegistry();
  // Standard: production's Essential / All columns (counted from the row end).
  // A saved view: its own columns and fixed widths; the toggle does not apply.
  // A view showing the Job time column also hides the time stacked under the Job PIC.
  const viewMode = `${layout.tableClassName} ${layout.keys.includes('jobTime') ? ALL_COLUMNS : ''}`.trim();
  const columnMode = layout.fixed ? viewMode : `w-full [&>thead>tr>th]:table-cell [&>tbody>tr>td]:table-cell ${allColumns ? ALL_COLUMNS : ESSENTIAL_HIDE}`;
  const tableWidth = layout.keys.reduce((sum, key) => sum + (layout.resolved.get(key)?.width ?? 0), 0);
  return (
    <table
      data-reorder-list
      data-columns={layout.fixed ? 'view' : allColumns ? 'all' : 'essential'}
      className={`hidden md:table text-sm ${columnMode}`}
    >
      <thead>
        <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
          {reorder && <RunOrderTh />}
          {layout.keys.map((key) => <HeadCell key={key} col={SLOT_COLUMNS[key]} layout={layout} tableWidth={tableWidth} sort={sort} onSort={onSort} />)}
        </tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {adding && (
          <NewJobForm date={date} timeSlot={slotKey} currentCount={jobCount} maxSlots={maxSlots} onClose={onCloseAdding} onCreated={onCreated} colSpan={layout.keys.length + (reorder ? 1 : 0)} />
        )}
        {rows.map((j, index) => {
          const expanded = expandedId === j.id;
          return (
            <SlotJobRow
              key={j.id}
              job={j}
              slotKey={slotKey}
              slotLabel={slotLabel}
              date={date}
              expanded={expanded}
              freshCls={glowClass(getFresh('detailing', j.id))}
              needsYouFilter={needsYouFilter}
              chain={chains.get(s(j.vehicleNumber).toUpperCase())}
              onToggle={() => setExpandedId(expanded ? null : j.id)}
              onEdit={() => onEdit(j)}
              onAssign={() => onAssign(j)}
              handleSave={handleSave}
              setSendTarget={setSendTarget}
              reorder={rowReorder(reorder, j, index)}
              layout={layout}
            />
          );
        })}
        {ghosts.map((g) => <GhostRow key={`ghost-${g.id}`} ghost={g} runOrder={Boolean(reorder)} layout={layout} />)}
      </tbody>
    </table>
  );
}
