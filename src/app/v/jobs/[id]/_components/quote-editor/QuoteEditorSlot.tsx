'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { vendorApi } from '@/lib/vendorPortal/client';
import type { VendorQuotationDto } from '../../../../_lib/types';
import QuotationSummary from '../QuotationSummary';
import { editModeFor } from './editorModel';
import QuoteEditor from './QuoteEditor';
import { useQuoteActions } from './useQuoteActions';

const TEMPLATES_STALE_MS = 5 * 60_000;

/**
 * Decides what the quote region shows: the editor (submit / amend), or the
 * read-only quote with Amend + Withdraw while it waits on Goldbell, or just
 * the read-only quote once decided.
 */
export default function QuoteEditorSlot({ jobId, quotation }: { jobId: string; quotation: VendorQuotationDto | null }) {
  const queryClient = useQueryClient();
  const [amending, setAmending] = useState(false);
  const [reloads, setReloads] = useState(0);
  const mode = quotation ? editModeFor(quotation.status) : null;
  const editing = mode === 'submit' || (mode === 'amend' && amending);

  const templates = useQuery({
    queryKey: ['vendor', 'templates'],
    queryFn: ({ signal }) => vendorApi.get<string[]>('/api/vendor/templates', signal),
    staleTime: TEMPLATES_STALE_MS,
    enabled: editing,
  });

  if (!quotation || !mode) return <QuotationSummary quotation={quotation} />;

  const reload = () => {
    setAmending(false);
    setReloads((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: ['vendor', 'job', jobId] });
  };

  return (
    <div className="flex flex-col gap-4">
      {quotation.status === 'REJECTED' && quotation.rejectionReason && (
        <div className="rounded-lg border-l-4 border-primary bg-[var(--status-warning-bg)] px-4 py-3">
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
          templates={templates.data ?? []}
          onReload={reload}
          onCancel={mode === 'amend' ? () => setAmending(false) : undefined}
        />
      ) : (
        <PendingQuote jobId={jobId} quotation={quotation} onAmend={() => setAmending(true)} />
      )}
    </div>
  );
}

function PendingQuote({ jobId, quotation, onAmend }: { jobId: string; quotation: VendorQuotationDto; onAmend: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const { withdraw } = useQuoteActions(jobId, quotation.id);
  return (
    <>
      <QuotationSummary quotation={quotation} />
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
        {withdraw.isError && (
          <p role="alert" className="text-mobile-support text-[var(--status-danger-fg)]">{withdraw.error.message}</p>
        )}
      </ConfirmDialog>
    </>
  );
}
