'use client';

import { rowToggleProps } from '@/components/ui/table/rowToggle';
import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { TruncCell } from '@/components/ui/table';
import type { ChainSummary } from '@/lib/replacementChain';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { SLOT_TABLE_COLS, carriedBadge, needsYouClass, taskRowClass } from '../../_lib/slotRow';
import JobDetailExpanded from '../JobDetailExpanded';
import ReplacementCell from './ReplacementCell';
import { CcrCell, ScopeCell, WorkshopCell } from './PairCells';

const TD = 'px-3 py-2.5 align-top';
const stop = (e: React.MouseEvent) => e.stopPropagation();

interface SlotJobRowProps {
  job: DetailingJob;
  slotKey: string;
  slotLabel: string;
  date: string;
  expanded: boolean;
  freshCls: string;
  needsYouFilter: NeedsYouCategory | null;
  chain: ChainSummary | undefined;
  onToggle: () => void;
  onEdit: () => void;
  onAssign: () => void;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
}

function VehicleCell({ job, expanded }: { job: DetailingJob; expanded: boolean }) {
  const carried = carriedBadge(job);
  return (
    <span className="flex items-start gap-1.5">
      <svg className={`mt-1 size-3 shrink-0 text-neutral-400 transition-transform ${expanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
      <span className="min-w-0 leading-tight">
        <span className="block whitespace-nowrap text-sm font-medium tabular-nums text-charcoal">{s(job.vehicleNumber) || '—'}</span>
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
      className="interactive inline-flex size-7 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-500 hover:border-charcoal hover:text-charcoal"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
      </svg>
    </button>
  );
}

/** One job on the desktop slot table, plus its expanded detail row. */
export default function SlotJobRow(props: SlotJobRowProps) {
  const { job: j, slotKey, slotLabel, date, expanded, freshCls, needsYouFilter, chain, onToggle, onEdit, onAssign, handleSave, setSendTarget } = props;
  return (
    <Fragment>
      <tr
        className={`cursor-pointer text-sm transition-colors ${freshCls} ${needsYouClass(j, slotKey, needsYouFilter)} ${taskRowClass(j, expanded)}`} {...rowToggleProps(expanded, onToggle)}
      >
        <td className={`${TD} text-neutral-700`}>
          {s(j.jobPic) ? <TruncCell text={s(j.jobPic)} className="max-w-[8rem] xl:max-w-[10rem]" /> : <span className="text-neutral-300">—</span>}
          {/* Essential view below 2xl: the Job time column is hidden, the time stacks here. */}
          {s(j.jobTime) && <span data-essential-stack className="block whitespace-nowrap text-xs tabular-nums text-neutral-500 2xl:hidden">{s(j.jobTime)}</span>}
        </td>
        <td className={`${TD} min-w-[7.5rem]`}><VehicleCell job={j} expanded={expanded} /></td>
        <td className={`${TD} text-neutral-600`}><CompanyCell job={j} /></td>
        <td className={`${TD} hidden text-neutral-600 lg:table-cell`}><ScopeCell job={j} /></td>
        <td className={`${TD} hidden text-neutral-600 lg:table-cell`}><WorkshopCell job={j} /></td>
        <td className={`${TD} hidden lg:table-cell`}><CcrCell job={j} /></td>
        <td className={`${TD} hidden text-neutral-600 xl:table-cell`}><TruncCell text={s(j.address)} className="max-w-[12rem]" /></td>
        <td className={`${TD} hidden whitespace-nowrap tabular-nums text-neutral-600 lg:table-cell`}>{s(j.jobTime) || <span className="text-neutral-300">—</span>}</td>
        <td className={`${TD} hidden lg:table-cell`} onClick={stop}>
          <ReplacementCell job={j} chain={chain} onSave={handleSave} onAssign={onAssign} />
        </td>
        <td className={`${TD} hidden text-neutral-600 xl:table-cell`}><TruncCell text={s(j.remarks)} className="max-w-[12rem]" /></td>
        <td className={`${TD} hidden text-neutral-600 xl:table-cell`}><TruncCell text={s(j.vehReplRemarks)} className="max-w-[12rem]" /></td>
        <td className={TD}><StatusBadge status={j.status} size="sm" /></td>
        <td className={`${TD} text-right`} onClick={stop}><EditButton plate={s(j.vehicleNumber)} onEdit={onEdit} /></td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={SLOT_TABLE_COLS} className="p-0" onClick={stop}>
            <JobDetailExpanded job={j} date={date} slotKey={slotKey} slotLabel={slotLabel} handleSave={handleSave} setSendTarget={setSendTarget} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}
