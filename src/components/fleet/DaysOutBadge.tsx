'use client';

interface DaysOutBadgeProps {
  daysOut: number | null;
}

export default function DaysOutBadge({ daysOut }: DaysOutBadgeProps) {
  if (daysOut === null || daysOut === undefined) return null;

  let colorClass = 'text-neutral-500';
  if (daysOut >= 15) {
    colorClass = 'bg-red-50 text-red-600 font-semibold';
  } else if (daysOut >= 8) {
    colorClass = 'bg-amber-50 text-amber-600';
  }

  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-[11px] ${colorClass}`}
      title={`${daysOut} days out`}
    >
      {daysOut}d
    </span>
  );
}
