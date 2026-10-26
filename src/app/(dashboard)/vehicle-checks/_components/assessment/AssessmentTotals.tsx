'use client';

import { hasUnapprovedRaise } from '@/lib/damageBilling/adjustments';
import type { Preview } from '../../_lib/assessment/draft';
import { money } from '../../_lib/assessment/format';
import AssessmentPanel from './AssessmentPanel';

interface AssessmentTotalsProps {
  preview: Preview;
  gstRate: number;
  /** Price table / allowance / panels changed since the last save. */
  reprice: boolean;
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={strong ? 'text-sm font-semibold text-charcoal' : 'text-sm text-neutral-600'}>{label}</dt>
      <dd className={strong ? 'text-lg font-semibold tabular-nums text-charcoal' : 'text-sm tabular-nums text-charcoal'} data-testid={`total-${label.split(' ')[0].toLowerCase()}`}>{value}</dd>
    </div>
  );
}

function Notes({ preview, reprice }: Omit<AssessmentTotalsProps, 'gstRate'>) {
  const unpriced = preview.result.lines.filter((l) => l.amount === null).length;
  const notes = [
    reprice ? { key: 'reprice', text: 'Price table, allowance and panel changes are re-priced when you save — these totals are an estimate until then.' } : null,
    unpriced > 0 ? { key: 'unpriced', text: `${unpriced} line${unpriced === 1 ? '' : 's'} still need${unpriced === 1 ? 's' : ''} a price (or removing) before signing.` } : null,
    hasUnapprovedRaise(preview.result.lines) ? { key: 'raise', text: 'Priced above the rate card: saving sends this assessment to a manager.' } : null,
  ].filter((n): n is { key: string; text: string } => n !== null);
  if (notes.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-xs text-[var(--status-warning-fg)]">
      {notes.map((n) => <li key={n.key}>{n.text}</li>)}
    </ul>
  );
}

/** Subtotal, GST and total — live from the draft, the same arithmetic the server stores. */
export default function AssessmentTotals({ preview, gstRate, reprice }: AssessmentTotalsProps) {
  const { totals } = preview;
  return (
    <AssessmentPanel title="Totals">
      <dl className="flex flex-col gap-1.5">
        <Row label="Subtotal" value={money(totals.subtotal)} />
        <Row label={`GST ${Math.round(gstRate * 10000) / 100}%`} value={money(totals.gst)} />
        <Row label="Total" value={money(totals.total)} strong />
      </dl>
      <Notes preview={preview} reprice={reprice} />
    </AssessmentPanel>
  );
}
