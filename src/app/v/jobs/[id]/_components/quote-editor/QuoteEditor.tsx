'use client';

import { useEffect, useRef, useState } from 'react';
import { VendorApiError } from '@/lib/vendorPortal/client';
import { MAX_LINES } from '@/lib/vendorPortal/totals';
import type { VendorQuotationDto } from '../../../../_lib/types';
import {
  blankLine, editorTotals, hasErrors, initialLines, lineErrors, moveLine, toSubmitLines, updateLine,
  type EditMode, type EditorLine,
} from './editorModel';
import LineRow from './LineRow';
import ReviewSheet from './ReviewSheet';
import SaveStatus, { ConflictBanner } from './SaveStatus';
import TotalsBar from './TotalsBar';
import UndoBar from './UndoBar';
import { useQuoteActions } from './useQuoteActions';
import { useQuoteDraft } from './useQuoteDraft';

interface QuoteEditorProps {
  jobId: string;
  quotation: VendorQuotationDto;
  mode: EditMode;
  templates: readonly string[];
  onReload: () => void;
  /** Amend mode only: back to the read-only quote without sending. */
  onCancel?: () => void;
}

interface Removed {
  line: EditorLine;
  index: number;
}

const SECONDARY =
  'inline-flex h-11 items-center gap-2 rounded-md border border-charcoal px-4 text-mobile-support font-semibold text-charcoal ' +
  'transition-colors hover:bg-command-hover-bg active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-charcoal disabled:cursor-not-allowed disabled:opacity-50';

export default function QuoteEditor({ jobId, quotation, mode, templates, onReload, onCancel }: QuoteEditorProps) {
  const [lines, setLines] = useState<EditorLine[]>(() => initialLines(quotation));
  const [attempted, setAttempted] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [sendConflict, setSendConflict] = useState<string | null>(null);
  const focusRef = useRef<string | null>(null);

  const draft = useQuoteDraft({ quotationId: quotation.id, revision: quotation.revision, lines, enabled: mode === 'submit' });
  const { send } = useQuoteActions(jobId, quotation.id);
  const conflict = sendConflict ?? (draft.kind === 'conflict' ? draft.message : null);

  // Move focus after the DOM has the new line (add) or the restored one (undo).
  useEffect(() => {
    if (!focusRef.current) return;
    document.getElementById(focusRef.current)?.focus();
    focusRef.current = null;
  });

  const errors = lines.map(lineErrors);
  const errorCount = errors.filter(hasErrors).length;
  const totals = editorTotals(lines);

  function addLine() {
    const line = blankLine(lines[lines.length - 1]?.itemType);
    focusRef.current = `${line.id}-description`;
    setLines([...lines, line]);
  }

  function removeLine(index: number) {
    setRemoved({ line: lines[index], index });
    setLines(lines.filter((_, i) => i !== index));
  }

  function undoRemove() {
    if (!removed) return;
    const next = [...lines];
    next.splice(Math.min(removed.index, next.length), 0, removed.line);
    focusRef.current = `${removed.line.id}-description`;
    setLines(next);
    setRemoved(null);
  }

  function openReview() {
    setAttempted(true);
    if (errorCount > 0) {
      const first = errors.findIndex(hasErrors);
      const field = (['description', 'quantity', 'unitPrice'] as const).find((f) => errors[first][f]);
      document.getElementById(`${lines[first].id}-${field}`)?.focus();
      return;
    }
    send.reset();
    setReviewOpen(true);
  }

  function confirmSend(notes: string) {
    send.mutate(
      { action: mode, lines: toSubmitLines(lines), expectedRevision: quotation.revision, notes: notes.trim() || undefined },
      {
        onSuccess: () => setReviewOpen(false),
        onError: (err) => {
          if (err instanceof VendorApiError && err.status === 409) {
            setReviewOpen(false);
            setSendConflict(err.message);
          }
        },
      },
    );
  }

  const sendLabel = mode === 'amend' ? 'Review amendment' : 'Review & send';
  const shown = (i: number) => (attempted ? errors[i] : visibleErrors(lines[i], errors[i]));

  return (
    <section aria-labelledby="editor-heading" className="@container flex flex-col gap-4">
      {conflict && <ConflictBanner message={conflict} onReload={onReload} />}
      <div className="grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_18rem] @4xl:items-start">
        <div className="rounded-lg border border-warm-border bg-surface-raised px-4 pb-2 pt-5 shadow-[var(--shadow-card)] sm:px-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="editor-heading" className="font-display text-xl font-medium text-charcoal">
                {mode === 'amend' ? 'Amend your quote' : 'Write your quote'}
              </h2>
              <p className="font-mono text-mobile-label tabular-nums text-neutral-600">
                {quotation.ref} · r{quotation.revision} · {lines.length}/{MAX_LINES} lines
              </p>
            </div>
            {mode === 'submit' ? <SaveStatus status={draft} /> : <p className="text-mobile-label text-neutral-500">Not sent until you confirm</p>}
          </div>
          {attempted && errorCount > 0 && (
            <p role="alert" className="mt-3 text-mobile-support font-semibold text-[var(--status-danger-fg)]">
              {errorCount === 1 ? '1 line needs attention' : `${errorCount} lines need attention`} before sending.
            </p>
          )}
          <ol className="mt-1">
            {lines.map((line, i) => (
              <LineRow
                key={line.id}
                line={line}
                index={i}
                count={lines.length}
                errors={shown(i)}
                templates={templates}
                onChange={(patch) => setLines((ls) => updateLine(ls, line.id, patch))}
                onMove={(delta) => setLines((ls) => moveLine(ls, i, delta))}
                onRemove={() => removeLine(i)}
              />
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-warm-border py-3">
            <button type="button" className={SECONDARY} onClick={addLine} disabled={lines.length >= MAX_LINES}>
              <span aria-hidden>＋</span> Add line
            </button>
            {onCancel && (
              <button type="button" className="h-11 px-2 text-mobile-support font-semibold text-neutral-600 underline-offset-4 hover:text-charcoal hover:underline focus-visible:outline-2 focus-visible:outline-charcoal" onClick={onCancel}>
                Cancel amendment
              </button>
            )}
          </div>
        </div>
        <TotalsBar
          totals={totals}
          action={
            <button
              type="button"
              onClick={openReview}
              disabled={conflict !== null}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-mobile-body font-semibold text-charcoal transition-[background-color,transform] duration-150 hover:bg-primary-dark active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sendLabel} <span aria-hidden>→</span>
            </button>
          }
        />
      </div>
      <UndoBar removed={removed?.line.description ?? null} key={removed?.line.id} onUndo={undoRemove} onExpire={() => setRemoved(null)} />
      <ReviewSheet
        open={reviewOpen}
        mode={mode}
        lines={reviewOpen ? toSubmitLines(lines) : []}
        pending={send.isPending}
        error={send.isError && !(send.error.status === 409) ? send.error.message : null}
        onClose={() => setReviewOpen(false)}
        onConfirm={confirmSend}
      />
    </section>
  );
}

/** Before the first send attempt, only flag what is wrong — not what is merely empty. */
function visibleErrors(line: EditorLine, e: ReturnType<typeof lineErrors>) {
  return {
    description: line.description.trim() === '' ? undefined : e.description,
    quantity: line.quantity.trim() === '' ? undefined : e.quantity,
    unitPrice: line.unitPrice.trim() === '' ? undefined : e.unitPrice,
  };
}
