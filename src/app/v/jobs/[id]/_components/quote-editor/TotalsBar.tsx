import { fmtMoney } from '@/lib/format/number';
import { GST_RATE, type QuoteTotals } from '@/lib/vendorPortal/totals';
import { MANAGER_THRESHOLD } from './editorModel';

export const MANAGER_HINT = 'Over $1,000 — goes to the Goldbell manager for approval';

interface TotalsBarProps {
  totals: Pick<QuoteTotals, 'subtotal' | 'taxAmount' | 'totalAmount'>;
  /** The primary action (Send / Send amendment), placed under the figures. */
  action: React.ReactNode;
}

/**
 * Running totals. Phones: a sticky bar pinned to the bottom of the viewport
 * (total + action always reachable). Desktop: a side card beside the lines.
 */
export default function TotalsBar({ totals, action }: TotalsBarProps) {
  const overThreshold = totals.subtotal > MANAGER_THRESHOLD;
  const gstPct = `${Math.round(GST_RATE * 100)}%`;
  return (
    <aside
      aria-label="Quote totals"
      className={
        'sticky bottom-0 z-10 -mx-4 border-t-[3px] border-primary bg-charcoal px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-cream ' +
        'sm:mx-0 sm:rounded-lg sm:px-5 @4xl:bottom-auto @4xl:top-6 @4xl:border-t-0 @4xl:border-l-[3px] @4xl:p-5'
      }
    >
      <dl className="font-mono tabular-nums">
        <div className="hidden justify-between gap-4 text-mobile-support text-neutral-300 @4xl:flex">
          <dt className="font-sans">Subtotal</dt>
          <dd>{fmtMoney(totals.subtotal)}</dd>
        </div>
        <div className="hidden justify-between gap-4 text-mobile-support text-neutral-300 @4xl:flex">
          <dt className="font-sans">GST {gstPct}</dt>
          <dd>{fmtMoney(totals.taxAmount)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 @4xl:mt-2 @4xl:border-t @4xl:border-neutral-500 @4xl:pt-2">
          <dt className="font-sans text-mobile-label uppercase tracking-label text-neutral-300">
            Total <span className="@4xl:hidden">incl. GST</span>
          </dt>
          <dd className="text-2xl font-semibold text-cream @4xl:text-3xl">{fmtMoney(totals.totalAmount)}</dd>
        </div>
      </dl>
      <p className="mt-0.5 font-mono text-mobile-label tabular-nums text-neutral-400 @4xl:hidden">
        {fmtMoney(totals.subtotal)} + GST {fmtMoney(totals.taxAmount)}
      </p>
      {overThreshold && (
        <p className="mt-2 flex items-start gap-2 text-mobile-label text-primary">
          <span aria-hidden>◆</span>
          {MANAGER_HINT}
        </p>
      )}
      <div className="mt-3">{action}</div>
    </aside>
  );
}
