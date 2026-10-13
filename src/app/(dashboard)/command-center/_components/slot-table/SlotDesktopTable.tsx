'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { fmtDate } from '@/lib/format/date';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import type { ChainSummary } from '@/lib/replacementChain';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob, GhostJob, SendTarget } from '../../_lib/types';
import { disabledReasonOf } from '../../_lib/slotReorderState';
import { s } from '../../_lib/constants';
import type { SortColumn, SortState } from '../../_lib/sortJobs';
import SortableTh from '../SortableTh';
import NewJobForm from '../NewJobForm';
import SlotJobRow from './SlotJobRow';
import ReorderHandle from './ReorderHandle';
import type { SlotReorderApi } from '../../_lib/useSlotReorder';
import { slotTableCols } from '../../_lib/slotRow';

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

const HEAD: { column: SortColumn; label: string; className?: string }[] = [
  { column: 'jobPic', label: 'Job PIC' },
  { column: 'vehicleNumber', label: 'Vehicle', className: 'min-w-[7.5rem]' },
  { column: 'company', label: 'Company' },
  { column: 'jobScope', label: 'Job scope', className: 'hidden lg:table-cell' },
  { column: 'workshop', label: 'Workshop', className: 'hidden lg:table-cell' },
  { column: 'ccr', label: 'CCR/SRT', className: 'hidden lg:table-cell' },
  { column: 'address', label: 'Address', className: 'hidden xl:table-cell' },
  { column: 'jobTime', label: 'Job time', className: 'hidden lg:table-cell' },
  { column: 'replacementVehicle', label: 'Repl. vehicle', className: 'hidden lg:table-cell' },
  { column: 'remarks', label: 'Remarks', className: 'hidden xl:table-cell' },
  { column: 'vehReplRemarks', label: 'Veh repl remarks', className: 'hidden xl:table-cell' },
  { column: 'status', label: 'Status' },
];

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
  /** Timed slots: drag-to-reorder state; null hides the run-order column. */
  reorder: SlotReorderApi | null;
}

/** Read-only tombstone for a job carried forward out of this slot. */
function GhostRow({ ghost: g, runOrder }: { ghost: GhostJob; runOrder: boolean }) {
  return (
    <tr className="bg-neutral-50/70 text-sm text-neutral-400">
      {runOrder && <td className="px-3 py-2" />}
      <td className="px-3 py-2">{s(g.jobPic) || '—'}</td>
      <td className="whitespace-nowrap px-3 py-2 tabular-nums line-through decoration-neutral-300">{s(g.vehicleNumber) || '—'}</td>
      <td className="max-w-[11rem] truncate px-3 py-2 italic" title={s(g.company)}>{s(g.company) || '—'}</td>
      <td className="hidden max-w-[14rem] truncate px-3 py-2 italic lg:table-cell" title={s(g.jobScope)}>{s(g.jobScope) || '—'}</td>
      <td className="hidden px-3 py-2 lg:table-cell">—</td>
      <td className="hidden px-3 py-2 lg:table-cell">—</td>
      <td className="hidden px-3 py-2 xl:table-cell">—</td>
      <td className="hidden px-3 py-2 lg:table-cell">—</td>
      <td className="hidden px-3 py-2 lg:table-cell">—</td>
      <td className="hidden px-3 py-2 xl:table-cell">—</td>
      <td className="hidden px-3 py-2 xl:table-cell">—</td>
      <td className="px-3 py-2">
        <StatusBadge tone="warning" size="sm">Carried forward → {g.movedToDate ? fmtDate(g.movedToDate) : '—'}</StatusBadge>
      </td>
      <td className="px-3 py-2" />
    </tr>
  );
}

/** Handle cell + drag preview for one row, or undefined off the timed slots. */
function rowReorder(reorder: SlotReorderApi | null, job: DetailingJob, index: number) {
  if (!reorder) return undefined;
  const row = reorder.row(job, index);
  const grip = <ReorderHandle plate={s(job.vehicleNumber)} reorder={row} disabledReason={disabledReasonOf(reorder.availability)} helpId={reorder.helpId} />;
  return { row, grip };
}

/** Leading run-order header: a muted "#" that explains itself on hover. */
function RunOrderTh() {
  return (
    <th className="label-th w-10 py-2 pl-2 pr-0 text-left" title="Run order — the sequence every CCE sees">
      <span aria-hidden="true">#</span>
      <span className="sr-only">Run order</span>
    </th>
  );
}

/** The md+ slot table: sortable light header, job rows, ghosts. */
export default function SlotDesktopTable(props: SlotDesktopTableProps) {
  const { slotKey, slotLabel, maxSlots, date, rows, jobCount, ghosts, allColumns, sort, onSort, adding, onCloseAdding, onCreated, expandedId, setExpandedId, needsYouFilter, chains, onEdit, onAssign, handleSave, setSendTarget, reorder } = props;
  const getFresh = useFreshRegistry();
  return (
    <table
      data-reorder-list
      data-columns={allColumns ? 'all' : 'essential'}
      className={`hidden md:table w-full text-sm [&>thead>tr>th]:table-cell [&>tbody>tr>td]:table-cell ${allColumns ? ALL_COLUMNS : ESSENTIAL_HIDE}`}
    >
      <thead>
        <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
          {reorder && <RunOrderTh />}
          {HEAD.map((h) => <SortableTh key={h.column} column={h.column} label={h.label} sort={sort} onSort={onSort} className={h.className} />)}
          <th className="label-th relative w-8 p-3 text-right"><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {adding && (
          <NewJobForm date={date} timeSlot={slotKey} currentCount={jobCount} maxSlots={maxSlots} onClose={onCloseAdding} onCreated={onCreated} colSpan={slotTableCols(Boolean(reorder))} />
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
            />
          );
        })}
        {ghosts.map((g) => <GhostRow key={`ghost-${g.id}`} ghost={g} runOrder={Boolean(reorder)} />)}
      </tbody>
    </table>
  );
}
