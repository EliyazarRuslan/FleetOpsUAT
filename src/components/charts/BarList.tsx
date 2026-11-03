'use client';

import { useState } from 'react';
import { CHART } from './chart-tokens';
import { CspDiv } from '@/components/security/Csp';
import { hasChartData } from './theme';
import ChartEmpty from './ChartEmpty';

export interface BarListProps {
  items: { label: string; count: number }[];
  colorFn?: (label: string) => string;
  valueFormat?: (n: number) => string;
}

// ── Horizontal bars — proportional fill per row ───────────────────────────
// Extracted verbatim from analytics/page.tsx, generalized: optional value
// formatter for the trailing figure. Default renders the raw count exactly as
// the original BarList did. Hovering a row lifts it out of the stack and adds
// its share of the total — information the static row doesn't already carry.
export default function BarList({ items, colorFn, valueFormat }: BarListProps) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(...items.map((i) => i.count), 1);
  const total = items.reduce((sum, i) => sum + i.count, 0);
  if (!hasChartData(items, ['count'])) return <ChartEmpty height={120} />;

  return (
    // react-doctor-disable-next-line react-doctor/no-redundant-roles -- explicit role="list" restores semantics Safari/VoiceOver strips when list-style is removed (Tailwind preflight)
    <ul role="list" className="space-y-2.5">
      {items.map((item) => {
        const isHover = hover === item.label;
        return (
          <li
            key={item.label}
            onMouseEnter={() => setHover(item.label)}
            onMouseLeave={() => setHover(null)}
            className={`-mx-2 rounded-md px-2 py-1 transition-colors ${isHover ? 'bg-[var(--color-muted-bg)]' : ''}`}
          >
            <dl className="flex items-center justify-between text-sm">
              <dt className="min-w-0 truncate font-medium text-charcoal">{String(item.label ?? '').replace(/_/g, ' ')}</dt>
              <dd className="shrink-0 pl-3 text-neutral-500 tabular-nums">
                {valueFormat ? valueFormat(item.count) : item.count}
                {isHover && total > 0 && (
                  <span className="ml-1.5">· {Math.round((item.count / total) * 100)}%</span>
                )}
              </dd>
            </dl>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100">
              <CspDiv
                className="h-2 w-full origin-left rounded-full transition-[transform,opacity]"
                style={{
                  transform: `scaleX(${item.count / max})`,
                  background: colorFn ? colorFn(item.label) : CHART.primary,
                  opacity: hover === null || isHover ? 1 : 0.45,
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
