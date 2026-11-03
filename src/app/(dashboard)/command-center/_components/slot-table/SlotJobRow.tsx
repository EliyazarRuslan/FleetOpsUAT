'use client';

import { Fragment, type ReactNode } from 'react';
import { rowClickProps } from '@/components/ui/table';
import type { ChainSummary } from '@/lib/replacementChain';
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import type { DetailingJob, SendTarget } from '../../_lib/types';
import { needsYouClass, taskRowClass } from '../../_lib/slotRow';
import type { RowReorder } from '../../_lib/useSlotReorder';
import JobDetailExpanded from '../JobDetailExpanded';
import { SLOT_COLUMNS, slotColumnClass, type SlotTableLayout } from './slotColumns';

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
  /** Timed slots: the run-order handle cell and the row's drag preview. */
  reorder?: { row: RowReorder; grip: ReactNode };
  /** Standard (adaptive) or a saved view's columns, order and widths. */
  layout: SlotTableLayout;
}

/** One job on the desktop slot table, plus its expanded detail row. */
export default function SlotJobRow(props: SlotJobRowProps) {
  const { job: j, slotKey, slotLabel, date, expanded, freshCls, needsYouFilter, chain, onToggle, onEdit, onAssign, handleSave, setSendTarget, reorder, layout } = props;
  // The open detail row moves with its job while it is dragged.
  const unit = reorder ? { 'data-reorder-unit': j.id, style: reorder.row.style } : {};
  return (
    <Fragment>
      <tr
        {...unit}
        className={`cursor-pointer text-sm transition-colors ${freshCls} ${needsYouClass(j, slotKey, needsYouFilter)} ${taskRowClass(j, expanded)} ${reorder?.row.motionClass ?? ''} ${reorder?.row.liftClass ?? ''}`} {...rowClickProps(onToggle)}
      >
        {reorder && <td className="w-10 py-1.5 pl-2 pr-0 align-top" onClick={stop}>{reorder.grip}</td>}
        {layout.keys.map((key) => {
          const col = SLOT_COLUMNS[key];
          const className = `${TD} ${slotColumnClass(col, layout)} ${col.tdClass ?? ''}`;
          const content = col.cell(j, { expanded, onToggle, chain, onEdit, onAssign, handleSave });
          // Controls inside (replacement, edit) must not toggle the row.
          return col.stopRowClick
            ? <td key={key} className={className} onClick={stop}>{content}</td>
            : <td key={key} className={className}>{content}</td>;
        })}
      </tr>
      {expanded && (
        <tr {...unit} className={reorder?.row.motionClass}>
          <td colSpan={layout.keys.length + (reorder ? 1 : 0)} className="p-0" onClick={stop}>
            <JobDetailExpanded job={j} date={date} slotKey={slotKey} slotLabel={slotLabel} handleSave={handleSave} setSendTarget={setSendTarget} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}
