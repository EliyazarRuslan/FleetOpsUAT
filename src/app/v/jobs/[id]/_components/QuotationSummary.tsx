import StatusBadge from '@/components/ui/StatusBadge';
import { fmtMoney } from '@/lib/format/number';
import { quotationTone } from '../../../_lib/jobPresentation';
import type { VendorLineDto, VendorQuotationDto } from '../../../_lib/types';
import styles from '../../../_components/vendorShell.module.css';

/** Content-derived keys; identical lines get an occurrence suffix. */
function keyedLines(lines: VendorLineDto[]): { key: string; line: VendorLineDto }[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const base = `${line.itemType}|${line.description}|${line.quantity}|${line.unitPrice}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: `${base}#${n}`, line };
  });
}

const TYPE_LABEL: Readonly<Record<string, string>> = { material: 'Part', labor: 'Labour', service: 'Service', other: 'Other' };

/**
 * Read-only view of the latest quotation.
 * M3.5 PLACEHOLDER: the quote editor (QuoteEditor) mounts in place of this
 * component on the job page — see the `data-slot="quote-editor"` region.
 */
export default function QuotationSummary({ quotation }: { quotation: VendorQuotationDto | null }) {
  if (!quotation) {
    return (
      <p className="text-mobile-support text-neutral-600">No quotation has been released for this job yet.</p>
    );
  }
  return (
    <div className={`${styles.ledgerSheet} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-6">
        <div>
          <h2 className="font-display text-xl font-medium text-charcoal">Quotation</h2>
          <p className="font-mono text-mobile-label tabular-nums text-neutral-600">
            {quotation.ref} · r{quotation.revision}
          </p>
        </div>
        <StatusBadge tone={quotationTone(quotation.status)}>{quotation.statusLabel}</StatusBadge>
      </div>
      {quotation.rejectionReason && (
        <p className="mx-5 mb-3 border-l-2 border-danger pl-3 text-mobile-support text-[var(--status-danger-fg)]">
          {quotation.rejectionReason}
        </p>
      )}
      {quotation.lines.length === 0 ? (
        <p className="px-5 pb-5 text-mobile-support text-neutral-600">No lines yet.</p>
      ) : (
        <table className="w-full text-mobile-support">
          <caption className="sr-only">Quotation lines</caption>
          <thead className="border-y border-warm-border bg-muted-bg text-mobile-label uppercase tracking-label text-neutral-600">
            <tr>
              <th scope="col" className="px-5 py-2 text-left font-semibold">Item</th>
              <th scope="col" className="hidden px-2 py-2 text-right font-semibold sm:table-cell">Qty × Unit</th>
              <th scope="col" className="px-5 py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dashed divide-warm-border">
            {keyedLines(quotation.lines).map(({ key, line: l }) => (
              <tr key={key}>
                <td className="px-5 py-2.5 align-top">
                  <span className="block text-charcoal">{l.description}</span>
                  <span className="text-mobile-label text-neutral-500">
                    {TYPE_LABEL[l.itemType] ?? l.itemType}
                    <span className="font-mono tabular-nums sm:hidden"> · {l.quantity} × {fmtMoney(l.unitPrice)}</span>
                  </span>
                </td>
                <td className="hidden whitespace-nowrap px-2 py-2.5 text-right align-top font-mono tabular-nums text-neutral-600 sm:table-cell">
                  {l.quantity} × {fmtMoney(l.unitPrice)}
                </td>
                <td className="whitespace-nowrap px-5 py-2.5 text-right align-top font-mono tabular-nums text-charcoal">
                  {fmtMoney(l.totalPrice)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="border-t-2 border-charcoal bg-muted-bg px-5 py-3 font-mono text-mobile-support tabular-nums">
        <Total label="Subtotal" value={quotation.subtotal} />
        <Total label="GST" value={quotation.taxAmount} />
        <Total label="Total" value={quotation.totalAmount} strong />
      </dl>
    </div>
  );
}

function Total({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-0.5 ${strong ? 'mt-1 border-t border-double border-charcoal pt-2 text-mobile-body font-semibold text-charcoal' : 'text-neutral-600'}`}>
      <dt className="font-sans">{label}</dt>
      <dd>{fmtMoney(value)}</dd>
    </div>
  );
}
