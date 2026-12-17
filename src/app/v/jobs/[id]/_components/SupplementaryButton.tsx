'use client';

import { useState } from 'react';
import { fmtMoneyLegacy } from '@/lib/format/number';
import { NEW_SUPPLEMENTARY } from './quote-editor/editorModel';
import QuoteEditor from './quote-editor/QuoteEditor';
import { useTemplates } from './quote-editor/useTemplates';

/** "Add an additional quote" → the same line editor in SUPPLEMENTARY mode (POST on send). */
export default function SupplementaryButton({ jobId, approvedSubtotal }: { jobId: string; approvedSubtotal: number }) {
  const [writing, setWriting] = useState(false);
  const templates = useTemplates(writing);

  if (writing) {
    return (
      <QuoteEditor
        jobId={jobId}
        quotation={NEW_SUPPLEMENTARY}
        mode="supplementary"
        templates={templates}
        onReload={() => setWriting(false)}
        onCancel={() => setWriting(false)}
      />
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed border-neutral-500 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-mobile-body font-semibold text-charcoal">Found more work?</p>
        <p className="text-mobile-support text-neutral-600">
          Send an additional quote — Goldbell approves it separately. Approved so far:{' '}
          <span className="font-mono tabular-nums text-charcoal">{fmtMoneyLegacy(approvedSubtotal)}</span>{' '}
          before GST.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setWriting(true)}
        className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md border border-charcoal px-4 text-mobile-support font-semibold text-charcoal transition-colors hover:bg-command-hover-bg active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        <span aria-hidden>＋</span> Add an additional quote
      </button>
    </div>
  );
}
