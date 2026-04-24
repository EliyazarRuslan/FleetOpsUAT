'use client';

import StatusBadge from '@/components/ui/StatusBadge';

interface DaysOutBadgeProps {
  daysOut: number | null;
}

export default function DaysOutBadge({ daysOut }: DaysOutBadgeProps) {
  if (daysOut === null || daysOut === undefined) return null;

  // Neutral (<=7d) → plain text, no pill; escalate to warning / danger via semantic tones.
  if (daysOut < 8) {
    return (
      <span className="text-xs text-neutral-500" title={`${daysOut} days out`}>
        {daysOut}d
      </span>
    );
  }

  const tone = daysOut >= 15 ? 'danger' : 'warning';
  return (
    <StatusBadge tone={tone} size="sm" className={daysOut >= 15 ? 'font-semibold' : undefined}>
      <span title={`${daysOut} days out`}>{daysOut}d</span>
    </StatusBadge>
  );
}
