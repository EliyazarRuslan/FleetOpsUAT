'use client';

import { fmtDateTime } from '@/lib/format/date';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import StatusBadge from '@/components/ui/StatusBadge';
import type { IncidentRow } from '@/lib/accidents/incidentList';
import { CLAIM_STATUS_LABELS, claimStatusTone, SEVERITY_LABELS, STATUS_TONES } from '@/lib/accidents/labels';
import { STATUS_LABELS } from '@/lib/accidents/vocabulary';
import { fmtSgDate } from '@/lib/sgTime';

const dash = (v: string | null) => v || '—';

function StatusChip({ row }: { row: IncidentRow }) {
  return <StatusBadge tone={STATUS_TONES[row.status]} size="sm">{STATUS_LABELS[row.status]}</StatusBadge>;
}

function Severity({ row }: { row: IncidentRow }) {
  if (!row.severity) return <span className="text-neutral-500">—</span>;
  return <StatusBadge tone={row.severity === 'MAJOR' ? 'danger' : 'warning'} size="sm">{SEVERITY_LABELS[row.severity]}</StatusBadge>;
}

function Claim({ row }: { row: IncidentRow }) {
  if (!row.claimStatus) return <span className="text-neutral-500">—</span>;
  return <StatusBadge tone={claimStatusTone(row.claimStatus)} size="sm">{CLAIM_STATUS_LABELS[row.claimStatus]}</StatusBadge>;
}

const COLUMNS: ResponsiveColumn<IncidentRow>[] = [
  { key: 'incidentNo', header: 'Incident no.', cell: (r) => <span className="font-semibold tabular-nums text-ink">{r.incidentNo}</span>, widthClass: 'whitespace-nowrap' },
  { key: 'vehicleNo', header: 'Plate', cell: (r) => <span className="font-semibold">{r.vehicleNo}</span>, widthClass: 'min-w-[7.5rem] whitespace-nowrap' },
  { key: 'status', header: 'Status', cell: (r) => <StatusChip row={r} /> },
  { key: 'severity', header: 'Severity', cell: (r) => <Severity row={r} /> },
  { key: 'daysDown', header: 'Days down', cell: (r) => (r.daysDown == null ? '—' : r.daysDown), alignClass: 'text-right tabular-nums' },
  { key: 'claimStatus', header: 'Claim', cell: (r) => <Claim row={r} />, hideOnMd: true },
  { key: 'insurer', header: 'Insurer', cell: (r) => dash(r.insurer), hideBelowXl: true },
  { key: 'workshop', header: 'Workshop', cell: (r) => dash(r.workshop), hideBelowXl: true },
  { key: 'accidentAt', header: 'Accident', cell: (r) => dash(fmtSgDate(r.accidentAt)), hideOnMd: true, widthClass: 'whitespace-nowrap' },
  { key: 'updatedAt', header: 'Last update', cell: (r) => fmtDateTime(r.updatedAt), widthClass: 'whitespace-nowrap' },
];

function MobileCard({ row }: { row: IncidentRow }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-ink">{row.vehicleNo}</span>
        <StatusChip row={row} />
      </div>
      <p className="text-xs text-neutral-700">{row.incidentNo} · {row.daysDown ?? 0} days down</p>
      <div className="flex flex-wrap gap-1.5"><Severity row={row} /><Claim row={row} /></div>
    </div>
  );
}

/** Incident cases, newest activity first; a row opens its case drawer. */
export default function IncidentsTable({ rows, resetKey, onOpen }: { rows: IncidentRow[]; resetKey: string; onOpen: (id: string) => void }) {
  return (
    <ResponsiveTable
      data={rows}
      resetKey={resetKey}
      columns={COLUMNS}
      rowKey={(r) => r.id}
      mobileCard={(r) => <MobileCard row={r} />}
      onRowClick={(r) => onOpen(r.id)}
      zebra
    />
  );
}
