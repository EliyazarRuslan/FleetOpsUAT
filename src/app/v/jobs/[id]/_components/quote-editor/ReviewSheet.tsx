'use client';

import { useId, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import { fmtMoney } from '@/lib/format/number';
import { LINE_TYPE_LABELS, priceLines, type VendorLine } from '@/lib/vendorPortal/totals';
import { FormAlert, SubmitButton } from '../../../../_components/FormControls';
import { MANAGER_THRESHOLD, MAX_NOTES, type EditMode } from './editorModel';
import { MANAGER_HINT } from './TotalsBar';

interface ReviewSheetProps {
  open: boolean;
  mode: EditMode;
  lines: VendorLine[];
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (notes: string) => void;
}

/** Last look before sending: every line, the totals, an optional note. */
export default function ReviewSheet({ open, mode, lines, pending, error, onClose, onConfirm }: ReviewSheetProps) {
  const titleId = useId();
  const notesId = useId();
  const [notes, setNotes] = useState('');
  const totals = priceLines(lines);
  const verb = mode === 'amend' ? 'Send amended quote' : 'Send quote';

  return (
    <Dialog isOpen={open} onClose={onClose} variant="sheet-bottom" size="lg" ariaLabelledBy={titleId} blockBackdropClose={pending}>
      <form
        className="flex max-h-[90dvh] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pending) onConfirm(notes);
        }}
      >
        <div className="border-b-[3px] border-primary bg-charcoal px-5 py-4 text-cream">
          <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-primary">Review</p>
          <h2 id={titleId} className="font-display text-2xl font-medium">{verb} to Goldbell</h2>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <ol className="divide-y divide-dashed divide-warm-border">
            {totals.lines.map((l) => (
              <li key={l.sortOrder} className="flex items-start justify-between gap-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-mobile-support text-charcoal">{l.description}</p>
                  <p className="font-mono text-mobile-label tabular-nums text-neutral-500">
                    {LINE_TYPE_LABELS[l.itemType]} · {l.quantity} × {fmtMoney(l.unitPrice)}
                  </p>
                </div>
                <p className="shrink-0 font-mono text-mobile-support tabular-nums text-charcoal">{fmtMoney(l.totalPrice)}</p>
              </li>
            ))}
          </ol>
          <dl className="mt-3 border-t-2 border-charcoal pt-2 font-mono text-mobile-support tabular-nums">
            <Row label="Subtotal" value={totals.subtotal} />
            <Row label="GST" value={totals.taxAmount} />
            <Row label="Total" value={totals.totalAmount} strong />
          </dl>
          {totals.subtotal > MANAGER_THRESHOLD && (
            <p className="mt-3 rounded-md bg-[var(--status-warning-bg)] px-3 py-2 text-mobile-support text-[var(--status-warning-fg)]">
              {MANAGER_HINT}
            </p>
          )}
          <label htmlFor={notesId} className="mt-4 block text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
            Note to Goldbell <span className="font-normal normal-case tracking-normal text-neutral-500">(optional)</span>
          </label>
          <textarea
            id={notesId}
            value={notes}
            maxLength={MAX_NOTES}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-2 block w-full rounded-md border border-neutral-500 bg-surface-raised px-3 py-2 text-mobile-body text-charcoal hover:border-charcoal focus-visible:border-charcoal focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--color-primary)]"
          />
          <p className="mt-1 text-right font-mono text-mobile-label tabular-nums text-neutral-500">{notes.length}/{MAX_NOTES}</p>
          <div className="mt-2">
            <FormAlert message={error} />
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-warm-border px-5 py-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="h-12 rounded-md border border-charcoal px-5 text-mobile-body font-semibold text-charcoal transition-colors hover:bg-command-hover-bg active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal disabled:opacity-50"
          >
            Keep editing
          </button>
          <div className="sm:w-64">
            <SubmitButton pending={pending} pendingLabel="Sending…">{verb}</SubmitButton>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

function Row({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between py-0.5 ${strong ? 'mt-1 border-t border-charcoal pt-1.5 text-mobile-body font-semibold text-charcoal' : 'text-neutral-600'}`}>
      <dt className="font-sans">{label}</dt>
      <dd>{fmtMoney(value)}</dd>
    </div>
  );
}
