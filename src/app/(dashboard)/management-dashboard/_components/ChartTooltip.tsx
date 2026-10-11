'use client';

interface TipEntry { name?: string; value?: number | string | null; color?: string; dataKey?: string | number }

interface Props {
  active?: boolean;
  payload?: TipEntry[];
  label?: string;
  /** Formats one value; defaults to the raw value. */
  format?: (value: number) => string;
}

/** Tooltip card shared by the Daily Jobs charts — one row per series. */
export default function ChartTooltip({ active, payload, label, format }: Props) {
  if (!active || !payload?.length) return null;
  return (
    <div className="card px-3 py-2 text-sm shadow-md">
      <p className="mb-1.5 font-semibold text-charcoal">{label}</p>
      <ul className="space-y-0.5">
        {payload.map((entry) => (
          <li key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-neutral-500">
              <span className="size-2 rounded-full" style={{ background: entry.color }} aria-hidden />
              {entry.name}
            </span>
            <span className="font-semibold tabular-nums text-charcoal">
              {entry.value == null ? '—' : format ? format(Number(entry.value)) : entry.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
