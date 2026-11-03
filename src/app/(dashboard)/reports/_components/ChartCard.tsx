'use client';

import { SPAN_CLASS, type ChartSpan } from '../_lib/chartLayout';

interface ChartCardProps {
  title: string;
  /** Muted note beside the title — usually what the chart measures. */
  caption?: string;
  span: ChartSpan;
  children: React.ReactNode;
}

/**
 * The panel one chart lives in: title row with a hairline below, and a width
 * that follows how much the chart carries (see chartSpan).
 */
export default function ChartCard({ title, caption, span, children }: ChartCardProps) {
  return (
    <figure className={`card flex min-w-0 flex-col overflow-hidden ${SPAN_CLASS[span]}`}>
      <figcaption className="flex min-w-0 items-baseline justify-between gap-3 border-b border-[var(--color-warm-border)] px-5 py-3">
        <h3 className="min-w-0 truncate text-sm font-semibold text-charcoal" title={title}>
          {title}
        </h3>
        {caption && <span className="shrink-0 text-xs text-neutral-500">{caption}</span>}
      </figcaption>
      <div className="min-w-0 flex-1 px-5 py-4">{children}</div>
    </figure>
  );
}
