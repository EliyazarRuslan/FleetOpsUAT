'use client';

interface ServicingBadgeProps {
  level: string | null;
  daysUntilDue?: number | null;
}

const LEVEL_STYLES: Record<string, string> = {
  NOT_DUE: 'bg-emerald-100 text-emerald-700',
  DUE_SOON: 'bg-yellow-100 text-yellow-700',
  SERVICING_DUE: 'bg-orange-100 text-orange-700',
  OVERDUE: 'bg-red-100 text-red-700 font-semibold',
};

const LEVEL_LABELS: Record<string, string> = {
  NOT_DUE: 'OK',
  DUE_SOON: 'Soon',
  SERVICING_DUE: 'Due',
  OVERDUE: 'OD',
};

export default function ServicingBadge({ level, daysUntilDue }: ServicingBadgeProps) {
  if (!level) return null;

  const style = LEVEL_STYLES[level] ?? 'bg-neutral-100 text-neutral-500';
  const label = LEVEL_LABELS[level] ?? level;

  const title = daysUntilDue !== null && daysUntilDue !== undefined
    ? `${Math.abs(daysUntilDue)} days ${daysUntilDue >= 0 ? 'until' : 'past'} due`
    : label;

  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-[11px] ${style}`}
      title={title}
    >
      {label}
    </span>
  );
}
