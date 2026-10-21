'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { comparisonText, newDamageText, ROLE_LABEL, ROLE_TONE } from '../_lib/format';
import type { VehicleCheckRow } from '../_lib/types';

export function RoleBadge({ role }: { role: VehicleCheckRow['role'] }) {
  return <StatusBadge tone={ROLE_TONE[role]} size="sm">{ROLE_LABEL[role]}</StatusBadge>;
}

/** New damage first (major = danger, minor = warning), then what was already there. */
export function DamageSummary({ row }: { row: Pick<VehicleCheckRow, 'newMarks' | 'preExisting' | 'role'> }) {
  const text = newDamageText(row.newMarks);
  return (
    <span className="flex flex-wrap items-center gap-1">
      {text ? (
        <StatusBadge tone={row.newMarks.major > 0 ? 'danger' : 'warning'} size="sm">{text}</StatusBadge>
      ) : (
        <span className="text-xs text-neutral-500">{row.role === 'CHECK_OUT' ? 'No damage marked' : 'No new damage'}</span>
      )}
      {row.preExisting > 0 && (
        <span className="text-xs tabular-nums text-neutral-500">{row.preExisting} pre-existing</span>
      )}
    </span>
  );
}

export function ComparisonCell({ row }: { row: VehicleCheckRow }) {
  const text = row.role === 'CHECK_IN' ? comparisonText(row) : null;
  return text
    ? <span className="whitespace-nowrap text-xs tabular-nums text-charcoal">{text}</span>
    : <span className="text-xs text-neutral-500">—</span>;
}

export function SentCell({ sentAt }: { sentAt: string | null }) {
  return sentAt
    ? <StatusBadge tone="success" size="sm">Emailed</StatusBadge>
    : <span className="text-xs text-neutral-500">Not sent</span>;
}
