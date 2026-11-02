'use client';

interface KpiCardProps {
  label: string;
  value: string | number;
  accent?: boolean;
  danger?: boolean;
  onClick?: () => void;
}

/** Compact lane shortcut; the button scrolls to its existing section. */
export default function KpiCard({ label, value, accent = false, danger = false, onClick }: KpiCardProps) {
  const valueColor = danger ? 'text-[var(--status-danger-fg)]' : 'text-ink';
  const body = (
    <dl className="flex items-center gap-2">
      <dt className="text-sm font-medium text-neutral-600">{label}</dt>
      <dd className={`flex items-center gap-2 text-sm font-semibold leading-tight tabular-nums ${valueColor}`}>
        {(accent || danger) && <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${danger ? 'bg-danger' : 'bg-primary'}`} />}
        {value}
      </dd>
    </dl>
  );
  return onClick ? (
    <button type="button" aria-label={`${label}: ${value}`} onClick={onClick} className="planner-lane interactive">{body}</button>
  ) : (
    <div role="group" aria-label={label} className="planner-lane">{body}</div>
  );
}
