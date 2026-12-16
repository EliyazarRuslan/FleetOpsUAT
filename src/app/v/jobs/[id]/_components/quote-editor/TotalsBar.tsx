import { fmtMoneyLegacy } from '@/lib/format/number';
import { GST_RATE, type QuoteTotals } from '@/lib/vendorPortal/totals';

interface TotalsBarProps {
  totals: Pick<QuoteTotals, 'subtotal' | 'taxAmount' | 'totalAmount'>;
  /** "1 line needs fixing" etc. — shown when any line is invalid (totals skip it). */
  blocker: string | null;
  blockerId: string;
  /** The primary action (Review & send / Review amendment). */
  action: React.ReactNode;
}

/**
 * The quote's foot line, pinned to the bottom of the viewport while the lines
 * scroll: total + action always in reach. Phones stack it; wide editors lay
 * subtotal · GST · total · action out in one ledger row.
 */
export default function TotalsBar({ totals, blocker, blockerId, action }: TotalsBarProps) {
  const gstPct = `${Math.round(GST_RATE * 100)}%`;
  return (
    <aside
      aria-label="Quote totals"
      className={
        'sticky bottom-0 z-10 -mx-4 border-t-[3px] border-primary bg-charcoal px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-cream ' +
        'sm:mx-0 sm:rounded-lg sm:px-5 @3xl:flex @3xl:items-center @3xl:gap-8 @3xl:py-4'
      }
    >
      <dl className="flex flex-1 flex-wrap items-baseline justify-between gap-x-8 gap-y-1 font-mono tabular-nums @3xl:justify-start">
        <div className="hidden items-baseline gap-2 text-mobile-support text-neutral-300 @3xl:flex">
          <dt className="font-sans">Subtotal</dt>
          <dd>{fmtMoneyLegacy(totals.subtotal)}</dd>
        </div>
        <div className="hidden items-baseline gap-2 text-mobile-support text-neutral-300 @3xl:flex">
          <dt className="font-sans">GST {gstPct}</dt>
          <dd>{fmtMoneyLegacy(totals.taxAmount)}</dd>
        </div>
        <div className="flex w-full items-baseline justify-between gap-3 @3xl:w-auto">
          <dt className="font-sans text-mobile-label uppercase tracking-label text-neutral-300">Total incl. GST</dt>
          <dd className="text-2xl font-semibold text-cream @3xl:text-3xl">{fmtMoneyLegacy(totals.totalAmount)}</dd>
        </div>
      </dl>
      <p className="mt-0.5 font-mono text-mobile-label tabular-nums text-neutral-400 @3xl:hidden">
        {fmtMoneyLegacy(totals.subtotal)} + GST {fmtMoneyLegacy(totals.taxAmount)}
      </p>
      {blocker && (
        <p id={blockerId} className="mt-2 flex items-center gap-2 text-mobile-label font-semibold text-primary @3xl:mt-0 @3xl:shrink-0">
          <span aria-hidden>◆</span>
          {blocker}
          <span className="sr-only"> — totals leave it out until it is fixed</span>
        </p>
      )}
      <div className="mt-3 @3xl:mt-0 @3xl:w-64 @3xl:shrink-0">{action}</div>
    </aside>
  );
}
