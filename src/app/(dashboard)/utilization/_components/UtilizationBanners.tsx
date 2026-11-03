'use client';

import { useId, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import Pagination from '@/components/ui/Pagination';
import { PLATE_COL, PlateCell, TD, TH, TruncCell, usePagedRows } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import { fmtInt, plural } from '@/lib/format/number';
import type { UtilizationReport, UtilizationVehicle } from '@/server/utilization';
import { foStatus, PAGE_SIZE } from './utilization.helpers';

/* ── Toggle button shared by the banners ──────────────────────────────────── */
function DisclosureButton({ open, onToggle, controls, children }: { open: boolean; onToggle: () => void; controls: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className="interactive inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      {children}
      <svg className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  );
}

/* ── Degraded-source banner: one line, details on demand ──────────────────── */
export function DegradedSourceBanner({ report }: { report: UtilizationReport }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  if (report.source !== 'fleet-listing-mirror') return null;
  return (
    <div role="status" className="card border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/70 px-4 py-2.5 text-sm text-[var(--status-warning-fg)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Degraded source:</span> showing the nightly Fleet Listing sync
          {report.mirrorSyncedAt ? ` (synced ${fmtDateTime(report.mirrorSyncedAt)})` : ''}.
        </p>
        <DisclosureButton open={open} onToggle={() => setOpen((v) => !v)} controls={detailId}>Details</DisclosureButton>
      </div>
      <p id={detailId} hidden={!open} className="mt-1.5 text-[var(--status-warning-fg)]">
        Live MX (Fabric) mirror unreachable. Grouping falls back to vehicle type, hired-out uses the customer-name
        proxy, and the product filter is unavailable. Daily snapshots pause while degraded so the trend never
        records proxy numbers.
      </p>
    </div>
  );
}

/* ── Conflicts — collapsible table, collapsed by default ──────────────────── */
function ConflictsTable({ conflicts }: { conflicts: UtilizationVehicle[] }) {
  const paged = usePagedRows(conflicts, String(conflicts.length), PAGE_SIZE);
  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-[var(--status-warning-border)] bg-surface-raised">
        <table className="w-full text-sm">
          <thead className="border-b border-[var(--color-warm-border)]">
            <tr>
              <th scope="col" className={TH}>Vehicle</th>
              <th scope="col" className={TH}>MX status</th>
              <th scope="col" className={TH}>FleetOps status</th>
              <th scope="col" className={TH}>Covering</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {paged.rows.map((v) => (
              <tr key={v.plate}>
                <td className={`${TD} ${PLATE_COL}`}><PlateCell plate={v.plate} /></td>
                <td className={TD}>{v.mxStatus ? <StatusBadge status={v.mxStatus} size="sm" /> : '—'}</td>
                <td className={TD}>{v.foCategory ? <StatusBadge status={foStatus(v.foCategory)} size="sm" /> : '—'}</td>
                <td className={`${TD} tabular-nums`}><TruncCell text={v.covers} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={paged.page} pageCount={paged.pageCount} onPage={paged.setPage} total={paged.total} pageSize={paged.pageSize} noun="conflict" />
    </>
  );
}

export function ConflictsBanner({ conflicts }: { conflicts: UtilizationVehicle[] }) {
  const [open, setOpen] = useState(false);
  const tableId = useId();
  if (conflicts.length === 0) return null;
  const noun = plural(conflicts.length, 'conflict');
  return (
    <section className="card border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/70 px-4 py-2.5 text-sm text-[var(--status-warning-fg)]" aria-label="Status conflicts">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1">
          <span className="font-semibold tabular-nums">{fmtInt(conflicts.length)} {noun}:</span> MX shows hired and FleetOps
          shows the vehicle out. Counted once, but ops should reconcile these.
        </p>
        <DisclosureButton open={open} onToggle={() => setOpen((v) => !v)} controls={tableId}>
          {open ? 'Hide' : 'Show'} {noun}
        </DisclosureButton>
      </div>
      <div id={tableId} hidden={!open} className="mt-2">
        {open && <ConflictsTable conflicts={conflicts} />}
      </div>
    </section>
  );
}

/* ── Unknown plates — excluded from every count ───────────────────────────── */
export function UnknownPlatesBanner({ unknownPlates }: { unknownPlates: UtilizationReport['unknownPlates'] }) {
  if (unknownPlates.length === 0) return null;
  const noun = plural(unknownPlates.length, 'plate');
  return (
    <div role="status" className="card border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/60 px-4 py-2.5 text-sm text-[var(--status-danger-fg)]">
      <p>
        <span className="font-semibold tabular-nums">{fmtInt(unknownPlates.length)} FleetOps replacement {noun}</span> not in
        the MX eligible fleet. Excluded from every count; fix the plate or the MX asset record.
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {unknownPlates.map((u) => (
          <li key={u.plate} className="whitespace-nowrap rounded-md bg-surface-raised/80 px-2 py-0.5 text-sm">
            <PlateCell plate={u.plate} />
            {u.covers && <span className="tabular-nums text-neutral-500"> → {u.covers}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
