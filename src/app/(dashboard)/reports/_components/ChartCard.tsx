'use client';

import { SPAN_CLASS, type ChartSpan } from '../_lib/chartLayout';

interface ChartCardProps {
  title: string;
  /** Small-caps line above the title — usually what the chart measures. */
  eyebrow?: string;
  span: ChartSpan;
  children: React.ReactNode;
}

/**
 * The panel one chart lives in. Header band follows DESIGN_SYSTEM §6 (eyebrow
 * over title, hairline below) and the card width comes from how much the chart
 * carries — see chartSpan — so the grid never reads as uniform template cards.
 */
export default function ChartCard({ title, eyebrow, span, children }: ChartCardProps) {
  return (
    <figure className={`card flex min-w-0 flex-col overflow-hidden ${SPAN_CLASS[span]}`}>
      <figcaption className="border-b border-[var(--color-warm-border)] px-5 py-3">
        {eyebrow && <p className="label-eyebrow text-[var(--color-primary-accessible)]">{eyebrow}</p>}
        <h3 className="mt-0.5 text-sm font-semibold text-charcoal">{title}</h3>
      </figcaption>
      <div className="min-w-0 flex-1 px-5 py-4">{children}</div>
    </figure>
  );
}

