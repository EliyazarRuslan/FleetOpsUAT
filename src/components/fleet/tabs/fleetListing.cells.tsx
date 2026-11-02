'use client';

import type { ReactElement } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import DispatchCell from '@/components/fleet/DispatchCell';
import { displaySalesperson } from '@/lib/salesperson';
import { s, vehicleTypeTone, type servicingBadge } from './fleetListing.helpers';
import type { FleetColumnKey } from './fleetListing.columns';
import type { FleetVehicle } from './fleetListingTypes';

export interface FleetCellContext {
  isExpanded: boolean;
  svcBadge: ReturnType<typeof servicingBadge>;
  dispatchMode: 'fleet' | 'idle';
  /** Fixed-layout (saved views) table: the column width governs, not a max-w cap. */
  fixed: boolean;
}

type CellRenderer = (v: FleetVehicle, ctx: FleetCellContext, extraClass: string) => ReactElement;

const cls = (base: string, extra: string) => (extra ? `${base} ${extra}` : base);

/** One renderer per desktop column; shared by the legacy and the saved-views table. */
export const FLEET_CELLS: Record<FleetColumnKey, CellRenderer> = {
  vehicleNumber: (v, { isExpanded }, extra) => (
    <td key="vehicleNumber" className={cls('px-3 py-2.5', extra)}>
      <span className="flex items-center gap-1.5">
        <svg className={`size-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
        <span className="font-bold text-ink">{s(v.vehicleNumber)}</span>
        {s(v.vehicleType) && <StatusBadge tone={vehicleTypeTone(s(v.vehicleType))} size="sm">{s(v.vehicleType)}</StatusBadge>}
      </span>
    </td>
  ),
  customerName: (v, { fixed }, extra) => (
    <td key="customerName" className={cls(`px-3 py-2.5 text-neutral-600${fixed ? '' : ' max-w-[200px]'} truncate`, extra)} title={s(v.customerName)}>{s(v.customerName) || '—'}</td>
  ),
  model: (v, { fixed }, extra) => (
    <td key="model" className={cls(`px-3 py-2.5 text-neutral-600${fixed ? '' : ' max-w-[200px]'} truncate`, extra)} title={s(v.model)}>{s(v.model) || '—'}</td>
  ),
  cceOwner: (v, _ctx, extra) => <td key="cceOwner" className={cls('px-3 py-2.5 text-neutral-700 font-medium', extra)}>{s(v.cceOwner) || '—'}</td>,
  backupCce: (v, _ctx, extra) => <td key="backupCce" className={cls('px-3 py-2.5 text-neutral-500', extra)}>{s(v.backupCce) || '—'}</td>,
  salesman: (v, _ctx, extra) => <td key="salesman" className={cls('px-3 py-2.5 text-neutral-500', extra)}>{displaySalesperson(s(v.salesman))}</td>,
  servicingOverdue: (_v, { svcBadge }, extra) => (
    <td key="servicingOverdue" className={cls('px-3 py-2.5', extra)}>
      {svcBadge ? <StatusBadge tone={svcBadge.tone} size="sm">{svcBadge.text}</StatusBadge> : <span className="text-neutral-300">—</span>}
    </td>
  ),
  dispatch: (v, { dispatchMode }, extra) => (
    <td key="dispatch" className={cls('px-3 py-2.5', extra)} onClick={(e) => e.stopPropagation()}>
      <DispatchCell
        vehicleNumber={s(v.vehicleNumber)}
        vehicleModel={s(v.model)}
        customerName={s(v.customerName)}
        cceOwner={s(v.cceOwner)}
        mode={dispatchMode}
      />
    </td>
  ),
};
