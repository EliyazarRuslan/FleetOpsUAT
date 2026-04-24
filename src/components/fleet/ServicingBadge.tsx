'use client';

import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';

interface ServicingBadgeProps {
  level: string | null;
  daysUntilDue?: number | null;
}

const LEVEL_TONE: Record<string, StatusTone> = {
  NOT_DUE: 'success',
  DUE_SOON: 'warning',
  SERVICING_DUE: 'warning',
  OVERDUE: 'danger',
};

const LEVEL_LABELS: Record<string, string> = {
  NOT_DUE: 'OK',
  DUE_SOON: 'Soon',
  SERVICING_DUE: 'Due',
  OVERDUE: 'OD',
};

export default function ServicingBadge({ level, daysUntilDue }: ServicingBadgeProps) {
  if (!level) return null;

  const tone = LEVEL_TONE[level] ?? 'neutral';
  const label = LEVEL_LABELS[level] ?? level;

  const title = daysUntilDue !== null && daysUntilDue !== undefined
    ? `${Math.abs(daysUntilDue)} days ${daysUntilDue >= 0 ? 'until' : 'past'} due`
    : label;

  return (
    <StatusBadge tone={tone} size="sm" className={level === 'OVERDUE' ? 'font-semibold' : undefined}>
      <span title={title}>{label}</span>
    </StatusBadge>
  );
}
