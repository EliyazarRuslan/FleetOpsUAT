'use client';

import { CHART } from './chart-tokens';

export interface BarListProps {
  items: { label: string; count: number }[];
  colorFn?: (label: string) => string;
  valueFormat?: (n: number) => string;
}

// ── Horizontal bars — proportional fill per row ───────────────────────────
// Extracted verbatim from analytics/page.tsx, generalized: optional value
// formatter for the trailing figure. Default renders the raw count exactly as
// the original BarList did.
export default function BarList({ items, colorFn, valueFormat }: BarListProps) {
  const max = Math.max(...items.map((i) => i.count), 1);
  return (
    // react-doctor-disable-next-line react-doctor/no-redundant-roles -- explicit role="list" restores semantics Safari/VoiceOver strips when list-style is removed (Tailwind preflight)
    <ul role="list" className="space-y-2.5">
      {items.map((item) => (
        <li key={item.label}>
          <dl className="flex items-center justify-between text-sm">
            <dt className="font-medium text-charcoal">{item.label.replace(/_/g, ' ')}</dt>
            <dd className="text-neutral-500 tabular-nums">{valueFormat ? valueFormat(item.count) : item.count}</dd>
          </dl>
          <div className="mt-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
            <div className="h-2 w-full origin-left rounded-full transition-transform" style={{ transform: `scaleX(${item.count / max})`, background: colorFn ? colorFn(item.label) : CHART.charcoal }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
