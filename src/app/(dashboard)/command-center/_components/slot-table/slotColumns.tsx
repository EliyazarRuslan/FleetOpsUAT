'use client';

import type { ReactNode } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { RowExpandButton, TruncCell } from '@/components/ui/table';
import { fmtDate } from '@/lib/format/date';
import type { ChainSummary } from '@/lib/replacementChain';
import type { ResolvedColumn } from '@/lib/tableViews/types';
import type { DetailingJob, GhostJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { carriedBadge } from '../../_lib/slotRow';
import { SLOT_COLUMN_KEYS, type SlotColumnKey } from '../../_lib/slotTable.columns';
import type { SortColumn } from '../../_lib/sortJobs';
import ReplacementCell from './ReplacementCell';
import { CcrCell, ScopeCell, WorkshopCell } from './PairCells';

/** What a cell needs from its row. */
export interface SlotCellContext {
  expanded: boolean;
  onToggle: () => void;
  chain: ChainSummary | undefined;
  onEdit: () => void;
  onAssign: () => void;
  handleSave: (id: string, key: string, value: string) => void;
}

export interface SlotColumn {
  key: SlotColumnKey;
  label: string;
  /** Header sort (per panel, session only); absent = not sortable. */
  sort?: SortColumn;
  /** Standard (adaptive) layout: responsive / width classes for th + td. */
  adaptive?: string;
  /** td-only classes in both layouts (colour, wrapping). */
  tdClass?: string;
  /** Clicks inside the cell don't toggle the row. */
  stopRowClick?: boolean;
  cell: (job: DetailingJob, ctx: SlotCellContext) => ReactNode;
  ghost: (ghost: GhostJob) => ReactNode;
}

const DASH = <span className="text-neutral-300">—</span>;

function VehicleCell({ job, expanded, onToggle }: { job: DetailingJob; expanded: boolean; onToggle: () => void }) {
  const carried = carriedBadge(job);
  return (
    <span className="block leading-tight">
      <RowExpandButton expanded={expanded} onToggle={onToggle} label={s(job.vehicleNumber) || 'job'}>
        <span className="whitespace-nowrap text-sm font-medium tabular-nums text-ink">{s(job.vehicleNumber) || '—'}</span>
      </RowExpandButton>
      <span className="block min-w-0 pl-[18px]">
        {s(job.vehicleModel) && <TruncCell text={s(job.vehicleModel)} className="max-w-[9rem] text-xs text-neutral-500" />}
        {carried && (
          <span title={carried.title} className="mt-0.5 inline-block">
            <StatusBadge tone={carried.tone} size="sm">{carried.label}</StatusBadge>
          </span>
        )}
      </span>
    </span>
  );
}

function CompanyCell({ job }: { job: DetailingJob }) {
  return (
    <>
      <TruncCell text={s(job.company)} className="max-w-[11rem]" />
      {s(job.username) && <TruncCell text={s(job.username)} className="max-w-[11rem] text-xs text-neutral-500" />}
    </>
  );
}

function EditButton({ plate, onEdit }: { plate: string; onEdit: () => void }) {
  return (
    <button
      type="button"
      onClick={onEdit}
      title="Edit job details"
      aria-label={`Edit job ${plate}`}
      className="interactive inline-flex size-7 items-center justify-center rounded-md border border-neutral-200 bg-surface-raised text-neutral-500 hover:border-ink hover:text-ink"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
      </svg>
    </button>
  );
}

const ghostItalic = (text: string) => <span className="italic">{text || '—'}</span>;

/** Every desktop slot-table column, in production order (SLOT_COLUMN_KEYS). */
export const SLOT_COLUMNS: Record<SlotColumnKey, SlotColumn> = {
  jobPic: {
    key: 'jobPic', label: 'Job PIC', sort: 'jobPic', tdClass: 'text-neutral-700',
    cell: (j) => (
      <>
        {s(j.jobPic) ? <TruncCell text={s(j.jobPic)} className="max-w-[8rem] xl:max-w-[10rem]" /> : DASH}
        {/* Essential view below 2xl: the Job time column is hidden, the time stacks here. */}
        {s(j.jobTime) && <span data-essential-stack className="block whitespace-nowrap text-xs tabular-nums text-neutral-500 2xl:hidden">{s(j.jobTime)}</span>}
      </>
    ),
    ghost: (g) => s(g.jobPic) || '—',
  },
  vehicleNumber: {
    key: 'vehicleNumber', label: 'Vehicle', sort: 'vehicleNumber', adaptive: 'min-w-[7.5rem]',
    cell: (j, c) => <VehicleCell job={j} expanded={c.expanded} onToggle={c.onToggle} />,
    ghost: (g) => <span className="whitespace-nowrap tabular-nums line-through decoration-neutral-300">{s(g.vehicleNumber) || '—'}</span>,
  },
  company: {
    key: 'company', label: 'Company', sort: 'company', tdClass: 'text-neutral-600',
    cell: (j) => <CompanyCell job={j} />,
    ghost: (g) => <span className="block max-w-[11rem] truncate italic" title={s(g.company)}>{s(g.company) || '—'}</span>,
  },
  jobScope: {
    key: 'jobScope', label: 'Job scope', sort: 'jobScope', adaptive: 'hidden lg:table-cell', tdClass: 'text-neutral-600',
    cell: (j) => <ScopeCell job={j} />,
    ghost: (g) => ghostItalic(s(g.jobScope)),
  },
  workshop: {
    key: 'workshop', label: 'Workshop', sort: 'workshop', adaptive: 'hidden lg:table-cell', tdClass: 'text-neutral-600',
    cell: (j) => <WorkshopCell job={j} />,
    ghost: () => '—',
  },
  ccr: {
    key: 'ccr', label: 'CCR/SRT', sort: 'ccr', adaptive: 'hidden lg:table-cell',
    cell: (j) => <CcrCell job={j} />,
    ghost: () => '—',
  },
  address: {
    key: 'address', label: 'Address', sort: 'address', adaptive: 'hidden xl:table-cell', tdClass: 'text-neutral-600',
    cell: (j) => <TruncCell text={s(j.address)} className="max-w-[12rem]" />,
    ghost: () => '—',
  },
  jobTime: {
    key: 'jobTime', label: 'Job time', sort: 'jobTime', adaptive: 'hidden lg:table-cell', tdClass: 'whitespace-nowrap tabular-nums text-neutral-600',
    cell: (j) => s(j.jobTime) || DASH,
    ghost: () => '—',
  },
  replacementVehicle: {
    key: 'replacementVehicle', label: 'Repl. vehicle', sort: 'replacementVehicle', adaptive: 'hidden lg:table-cell', stopRowClick: true,
    cell: (j, c) => <ReplacementCell job={j} chain={c.chain} onSave={c.handleSave} onAssign={c.onAssign} />,
    ghost: () => '—',
  },
  remarks: {
    key: 'remarks', label: 'Remarks', sort: 'remarks', adaptive: 'hidden xl:table-cell', tdClass: 'text-neutral-600',
    cell: (j) => <TruncCell text={s(j.remarks)} className="max-w-[12rem]" />,
    ghost: () => '—',
  },
  vehReplRemarks: {
    key: 'vehReplRemarks', label: 'Veh repl remarks', sort: 'vehReplRemarks', adaptive: 'hidden xl:table-cell', tdClass: 'text-neutral-600',
    cell: (j) => <TruncCell text={s(j.vehReplRemarks)} className="max-w-[12rem]" />,
    ghost: () => '—',
  },
  status: {
    key: 'status', label: 'Status', sort: 'status',
    cell: (j) => <StatusBadge status={j.status} size="sm" />,
    ghost: (g) => <StatusBadge tone="warning" size="sm">Carried forward → {g.movedToDate ? fmtDate(g.movedToDate) : '—'}</StatusBadge>,
  },
  actions: {
    key: 'actions', label: 'Actions', tdClass: 'text-right', stopRowClick: true,
    cell: (j, c) => <EditButton plate={s(j.vehicleNumber)} onEdit={c.onEdit} />,
    ghost: () => null,
  },
};

/**
 * The columns one slot table renders. Standard = production's adaptive
 * table: every column in production order with its responsive classes and
 * the panel's Essential / All columns toggle. Fixed = a saved view (or a
 * width / order change): the view's columns, order and CSP-safe widths.
 */
export interface SlotTableLayout {
  fixed: boolean;
  /** Ordered column keys to render (all of them in Standard). */
  keys: readonly SlotColumnKey[];
  /** Resolved view column per key (width class index, bounds). */
  resolved: ReadonlyMap<string, ResolvedColumn>;
  /** `fc-rt` + the nonced width class; only applied when fixed. */
  tableClassName: string;
  onResize: (key: string, width: number) => void;
  onResetWidth: (key: string) => void;
}

/** Production's table: no views (feature off) or the adaptive Standard view. */
export const STANDARD_SLOT_LAYOUT: SlotTableLayout = {
  fixed: false,
  keys: SLOT_COLUMN_KEYS,
  resolved: new Map(),
  tableClassName: '',
  onResize: () => {},
  onResetWidth: () => {},
};

/** td/th classes for a column in this layout (width class when the view sizes it). */
export function slotColumnClass(col: SlotColumn, layout: SlotTableLayout): string {
  const view = layout.resolved.get(col.key);
  const width = view ? `fc-cw-${view.index}` : '';
  return layout.fixed ? width : `${width} ${col.adaptive ?? ''}`.trim();
}
