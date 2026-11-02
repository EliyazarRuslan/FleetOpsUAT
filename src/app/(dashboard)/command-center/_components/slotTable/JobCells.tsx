'use client';

import type { ReactElement } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import ChainChip from '@/components/replacements/ChainChip';
import type { ChainSummary } from '@/lib/replacementChain';
import type { DetailingJob, GhostJob } from '../../_lib/types';
import { STATUS_LABEL, STATUS_TONE, s } from '../../_lib/constants';
import { normalizeWorkshopScopes } from '../../_lib/workshopScopes';
import type { SlotColumnKey } from '../../_lib/slotTable.columns';
import PicCell from '../PicCell';
import RemoveReplacementButton from '../RemoveReplacementButton';

export interface JobCellContext {
  isExpanded: boolean;
  chains: Map<string, ChainSummary>;
  handleSave: (id: string, key: string, value: string) => void;
  onAssign: (target: { vehicle: string; jobId: string }) => void;
  onEdit: (job: DetailingJob) => void;
}

type JobCell = (j: DetailingJob, ctx: JobCellContext, cls: string) => ReactElement;

const join = (base: string, extra: string) => (extra ? `${base} ${extra}` : base);
const stop = (e: React.MouseEvent) => e.stopPropagation();
const dash = <span className="text-neutral-300">—</span>;

function ReplacementCell({ j, ctx }: { j: DetailingJob; ctx: JobCellContext }) {
  if (s(j.replacementVehicle)) {
    return (
      <div className="min-w-0 leading-tight">
        <span className="flex flex-wrap items-center gap-1">
          <span className="whitespace-nowrap font-semibold text-ink">{s(j.replacementVehicle)}</span>
          <ChainChip root={s(j.vehicleNumber)} summary={ctx.chains.get(s(j.vehicleNumber).toUpperCase())} />
        </span>
        {s(j.replacementVehicleModel) && (
          <span className="block max-w-full truncate text-xs text-neutral-400" title={s(j.replacementVehicleModel)}>
            {s(j.replacementVehicleModel)}
          </span>
        )}
        {s(j.rplVehLocation) && (
          <span className="block max-w-full truncate text-xs text-neutral-500" title={s(j.rplVehLocation)}>{s(j.rplVehLocation)}</span>
        )}
        <div className="mt-1">
          <RemoveReplacementButton replacementVehicle={s(j.replacementVehicle)} sourceVehicleNumber={s(j.vehicleNumber)} />
        </div>
      </div>
    );
  }
  if (j.replacementDecision === 'NONE') {
    return (
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-500">No</span>
        <button
          type="button"
          onClick={() => ctx.handleSave(j.id, 'replacementDecision', '')}
          className="interactive shrink-0 text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-ink hover:underline"
          aria-label={`Undo no-replacement decision for ${s(j.vehicleNumber) || 'job'}`}
        >
          undo
        </button>
      </div>
    );
  }
  if (j.replacementDecision === 'NEEDED') {
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => ctx.onAssign({ vehicle: s(j.vehicleNumber), jobId: j.id })}
          disabled={!s(j.vehicleNumber)}
          className="interactive inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
          title="Assign replacement vehicle"
          aria-label={`Assign replacement vehicle for ${s(j.vehicleNumber) || 'job'}`}
        >
          <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Assign
        </button>
        <button
          type="button"
          onClick={() => ctx.handleSave(j.id, 'replacementDecision', '')}
          className="interactive shrink-0 text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-ink hover:underline"
          aria-label={`Undo replacement-needed decision for ${s(j.vehicleNumber) || 'job'}`}
        >
          undo
        </button>
      </div>
    );
  }
  return (
    <span className="inline-flex overflow-hidden rounded-md border border-neutral-200">
      <button
        type="button"
        onClick={() => ctx.handleSave(j.id, 'replacementDecision', 'NEEDED')}
        disabled={!s(j.vehicleNumber)}
        className="interactive inline-flex h-6 items-center px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/40"
        title="Replacement vehicle needed"
        aria-label={`Replacement needed for ${s(j.vehicleNumber) || 'job'}`}
      >
        Yes
      </button>
      <button
        type="button"
        onClick={() => ctx.handleSave(j.id, 'replacementDecision', 'NONE')}
        disabled={!s(j.vehicleNumber)}
        className="interactive inline-flex h-6 items-center border-l border-neutral-200 px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
        title="No replacement needed"
        aria-label={`No replacement needed for ${s(j.vehicleNumber) || 'job'}`}
      >
        No
      </button>
    </span>
  );
}

/** Pairs in stored order (assigned first), line-aligned across Workshop, Job Scope and CCR/SRT. */
function PairLines({ j, pick }: { j: DetailingJob; pick: 'scope' | 'workshop' | 'ccr' }) {
  const pairs = normalizeWorkshopScopes(j.workshopScopes);
  if (pick === 'scope') {
    if (pairs.length === 0) return <>{s(j.jobScope) || '—'}</>;
    return (
      <div className="space-y-0.5">
        {pairs.map((p, pi) => (
          <div key={pi} className="leading-tight">{p.scope || '—'}</div> // react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
        ))}
      </div>
    );
  }
  if (pick === 'workshop') {
    if (pairs.length === 0) return <span className="text-neutral-600">{s(j.sendToWorkshop) || '—'}</span>;
    return (
      <div className="space-y-0.5">
        {pairs.map((p, pi) => (
          <div key={pi} className="truncate leading-tight text-neutral-600" title={p.workshop}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array */}
            {p.workshop || '—'}
          </div>
        ))}
      </div>
    );
  }
  if (pairs.length === 0) return dash;
  return (
    <div className="space-y-0.5">
      {pairs.map((p, pi) => (
        <div key={pi} className="flex items-center gap-1.5 truncate leading-tight" title={p.ccr?.trim() || undefined}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array */}
          {p.ccr?.trim() ? (
            <>
              {/* Dispatch state dot: pulsing gold = in progress; green = visit done. */}
              <span
                className={`size-1.5 shrink-0 rounded-full ${p.completed ? 'bg-[var(--color-success)]' : 'animate-pulse bg-[var(--color-primary)]'}`}
                title={p.completed ? 'Completed by the assigned CCR' : `Assigned to ${p.ccr.trim()} — in progress`}
                aria-label={p.completed ? 'Completed by the assigned CCR' : `Assigned to ${p.ccr.trim()} — in progress`}
              />
              <span className="truncate text-3xs font-extrabold uppercase tracking-label text-ink">{p.ccr.trim()}</span>
            </>
          ) : dash}
        </div>
      ))}
    </div>
  );
}

/** Desktop slot-table cells, one per column key; width comes from the column class. */
export const JOB_CELLS: Record<SlotColumnKey, JobCell> = {
  jobPic: (j, _ctx, cls) => (
    <td key="jobPic" className={join('px-3 py-2.5', cls)} onClick={stop}><PicCell value={s(j.jobPic)} /></td>
  ),
  vehicleNumber: (j, { isExpanded }, cls) => (
    <td key="vehicleNumber" className={join('px-3 py-2.5', cls)}>
      <span className="flex items-center gap-1.5">
        <svg className={`size-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
        <span className="min-w-0 leading-tight">
          <span className="block text-sm font-semibold text-ink">{s(j.vehicleNumber) || '—'}</span>
          {s(j.vehicleModel) && (
            <span className="block max-w-full truncate text-xs text-neutral-400" title={s(j.vehicleModel)}>{s(j.vehicleModel)}</span>
          )}
          {(j.carriedCount ?? 0) > 0 && (
            <span
              className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label ${
                (j.carriedCount ?? 0) >= 2 ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' : 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
              }`}
              title={`Not taken since ${j.carriedFromDate ?? 'its original day'} — carried forward ${j.carriedCount} time${(j.carriedCount ?? 0) > 1 ? 's' : ''}`}
            >
              Carried · Day {(j.carriedCount ?? 0) + 1}
            </span>
          )}
        </span>
      </span>
    </td>
  ),
  company: (j, _ctx, cls) => (
    <td key="company" className={join('px-3 py-2.5 text-neutral-600', cls)} title={s(j.company)}>
      <span className="block truncate">{s(j.company) || dash}</span>
      {s(j.username) && (
        <span className="mt-0.5 block max-w-full truncate text-xs text-neutral-400" title={s(j.username)}>{s(j.username)}</span>
      )}
    </td>
  ),
  jobScope: (j, _ctx, cls) => (
    <td key="jobScope" className={join('whitespace-normal break-words px-3 py-2.5 text-neutral-600', cls)}><PairLines j={j} pick="scope" /></td>
  ),
  workshop: (j, _ctx, cls) => <td key="workshop" className={join('px-3 py-2.5', cls)}><PairLines j={j} pick="workshop" /></td>,
  ccr: (j, _ctx, cls) => <td key="ccr" className={join('px-3 py-2.5', cls)}><PairLines j={j} pick="ccr" /></td>,
  address: (j, _ctx, cls) => (
    <td key="address" className={join('px-3 py-2.5 text-neutral-600', cls)} title={s(j.address)}>
      <span className="block truncate">{s(j.address) || dash}</span>
    </td>
  ),
  jobTime: (j, _ctx, cls) => <td key="jobTime" className={join('px-3 py-2.5 text-neutral-600', cls)}>{s(j.jobTime) || dash}</td>,
  replacementVehicle: (j, ctx, cls) => (
    <td key="replacementVehicle" className={join('px-3 py-2.5', cls)} onClick={stop}><ReplacementCell j={j} ctx={ctx} /></td>
  ),
  remarks: (j, _ctx, cls) => (
    <td key="remarks" className={join('px-3 py-2.5 text-neutral-600', cls)} title={s(j.remarks)}>
      <span className="block whitespace-pre-wrap break-words line-clamp-2">{s(j.remarks) || dash}</span>
    </td>
  ),
  vehReplRemarks: (j, _ctx, cls) => (
    <td key="vehReplRemarks" className={join('px-3 py-2.5 text-neutral-600', cls)} title={s(j.vehReplRemarks)}>
      <span className="block whitespace-pre-wrap break-words line-clamp-2">{s(j.vehReplRemarks) || dash}</span>
    </td>
  ),
  status: (j, _ctx, cls) => (
    <td key="status" className={join('px-3 py-2.5', cls)}>
      <StatusBadge tone={STATUS_TONE[j.status] ?? 'neutral'} size="sm">{STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}</StatusBadge>
    </td>
  ),
  actions: (j, { onEdit }, cls) => (
    <td key="actions" className={join('px-3 py-2.5 text-right', cls)} onClick={stop}>
      <button
        type="button"
        onClick={() => onEdit(j)}
        title="Edit job details"
        aria-label={`Edit job ${s(j.vehicleNumber) || ''}`}
        className="interactive inline-flex size-7 items-center justify-center rounded-md border border-neutral-200 bg-surface-raised text-neutral-500 hover:border-ink hover:text-ink"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
        </svg>
      </button>
    </td>
  ),
};

function CarriedChip({ g }: { g: GhostJob }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--status-warning-fg)]">
      Carried forward → {g.movedToDate ?? '—'}
    </span>
  );
}

/**
 * Read-only tombstone row cells for the visible columns. The carried-forward
 * chip spans Status + Actions when both show (as before); otherwise it sits
 * in whichever of the two is visible.
 */
export function ghostCells(g: GhostJob, columns: ReadonlyArray<{ key: string; index: number }>): ReactElement[] {
  const out: ReactElement[] = [];
  const statusVisible = columns.some((c) => c.key === 'status');
  for (let i = 0; i < columns.length; i += 1) {
    const { key, index } = columns[i];
    const cls = `fc-cw-${index}`;
    if (key === 'status' && columns[i + 1]?.key === 'actions') {
      // Spans two columns, so it takes no single fc-cw width class.
      out.push(<td key="status" colSpan={2} className="px-3 py-2"><CarriedChip g={g} /></td>);
      i += 1;
    } else if (key === 'status' || (key === 'actions' && !statusVisible)) {
      out.push(<td key={key} className={`px-3 py-2 ${cls}`}><CarriedChip g={g} /></td>);
    } else if (key === 'jobPic') {
      out.push(<td key={key} className={`px-3 py-2 ${cls}`}>{s(g.jobPic) || '—'}</td>);
    } else if (key === 'vehicleNumber') {
      out.push(
        <td key={key} className={`px-3 py-2 ${cls}`}>
          <span className="flex items-center gap-1.5 opacity-70">
            <svg className="size-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 7l5 5-5 5" /></svg>
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-semibold line-through decoration-neutral-300">{s(g.vehicleNumber) || '—'}</span>
              {s(g.vehicleModel) && <span className="block max-w-full truncate text-xs">{s(g.vehicleModel)}</span>}
            </span>
          </span>
        </td>,
      );
    } else if (key === 'company') {
      out.push(<td key={key} className={`truncate px-3 py-2 italic ${cls}`}>{s(g.company) || '—'}</td>);
    } else if (key === 'jobScope') {
      out.push(<td key={key} className={`whitespace-normal break-words px-3 py-2 italic ${cls}`}>{s(g.jobScope) || '—'}</td>);
    } else {
      out.push(<td key={key} className={`px-3 py-2 ${cls}`}>—</td>);
    }
  }
  return out;
}
