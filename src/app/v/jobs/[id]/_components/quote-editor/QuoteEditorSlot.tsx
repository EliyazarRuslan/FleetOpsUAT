'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { VendorQuotationDto } from '../../../../_lib/types';
import OfflineNotice from '../../../../_components/OfflineNotice';
import QuotationSummary from '../QuotationSummary';
import { editModeFor } from './editorModel';
import QuoteEditor from './QuoteEditor';
import { useQuoteActions } from './useQuoteActions';
import { useTemplates } from './useTemplates';

/**
 * Decides what the quote region shows: the editor (submit / amend), or the
 * read-only quote with Amend + Withdraw while it waits on Goldbell, or just
 * the read-only quote once decided.
 */
interface QuoteEditorSlotProps {
  jobId: string;
  quotation: VendorQuotationDto | null;
  /** "Quotation" for the original, "Additional quote" for a supplementary. */
  title?: string;
  /** Job is closed: never offer editing. */
  readOnly?: boolean;
}

export default function QuoteEditorSlot({ jobId, quotation, title, readOnly = false }: QuoteEditorSlotProps) {
  const queryClient = useQueryClient();
  const [amending, setAmending] = useState(false);
  const [reloads, setReloads] = useState(0);
  const mode = quotation && !readOnly ? editModeFor(quotation.status) : null;
  const editing = mode === 'submit' || (mode === 'amend' && amending);

  const templates = useTemplates(editing);

  if (!quotation || !mode) return <QuotationSummary quotation={quotation} title={title} />;

  const reload = () => {
    setAmending(false);
    setReloads((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: ['vendor', 'job', jobId] });
  };

  return (
    <div className="flex flex-col gap-4">
      {quotation.status === 'REJECTED' && quotation.rejectionReason && (
        <div className="rounded-md border-l-4 border-primary bg-[var(--status-warning-bg)] px-4 py-3">
          <p className="text-mobile-label font-semibold uppercase tracking-label text-[var(--status-warning-fg)]">Goldbell asked for changes</p>
          <p className="mt-1 text-mobile-body text-charcoal">{quotation.rejectionReason}</p>
        </div>
      )}
      {editing ? (
        <QuoteEditor
          // A new revision (or an explicit reload) starts the editor from the server's copy.
          key={`${quotation.id}-${quotation.revision}-${reloads}`}
          jobId={jobId}
          quotation={quotation}
          mode={mode}
          templates={templates}
          onReload={reload}
          onCancel={mode === 'amend' ? () => setAmending(false) : undefined}
        />
      ) : (
        <PendingQuote jobId={jobId} quotation={quotation} title={title} onAmend={() => setAmending(true)} />
      )}
    </div>
  );
}

interface PendingQuoteProps {
  jobId: string;
  quotation: VendorQuotationDto;
  title?: string;
  onAmend: () => void;
}

function PendingQuote({ jobId, quotation, title, onAmend }: PendingQuoteProps) {
  const [confirming, setConfirming] = useState(false);
  const { withdraw } = useQuoteActions(jobId, quotation.id);
  return (
    <>
      <QuotationSummary quotation={quotation} title={title} />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onAmend}
          className="inline-flex h-12 items-center gap-2 rounded-md bg-primary px-5 text-mobile-body font-semibold text-charcoal transition-colors hover:bg-primary-dark active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          Amend quote <span aria-hidden>→</span>
        </button>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex h-12 items-center rounded-md border border-charcoal px-5 text-mobile-body font-semibold text-charcoal transition-colors hover:border-danger hover:text-danger active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          Withdraw
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Withdraw this quote?"
        description="Goldbell stops reviewing it. You can write and send a new quote afterwards."
        confirmLabel="Withdraw quote"
        variant="warning"
        loading={withdraw.isPending}
        reason={{ label: 'Reason (optional)', required: false }}
        onConfirm={({ reason }) =>
          withdraw.mutate(
            { expectedRevision: quotation.revision, reason: reason || undefined },
            { onSuccess: () => setConfirming(false) },
          )
        }
      >
        <OfflineNotice offline={withdraw.offline} pending={withdraw.isPending} onRetry={withdraw.retryLast} />
        {withdraw.isError && !withdraw.offline && (
          <p role="alert" className="text-mobile-support text-[var(--status-danger-fg)]">{withdraw.error.message}</p>
        )}
      </ConfirmDialog>
    </>
  );
}
