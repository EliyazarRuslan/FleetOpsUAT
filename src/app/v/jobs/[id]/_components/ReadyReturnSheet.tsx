'use client';

import { useId, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toast';
import { vendorApi } from '@/lib/vendorPortal/client';
import { useVendorMutation } from '@/lib/vendorPortal/useVendorMutation';
import { FormAlert, SubmitButton } from '../../../_components/FormControls';
import OfflineNotice from '../../../_components/OfflineNotice';
import { MAX_NOTES } from './quote-editor/editorModel';
import { useRefreshJob } from './quote-editor/useQuoteActions';

interface ReadyReturnSheetProps {
  jobId: string;
  open: boolean;
  onClose: () => void;
}

const CHECKS = [
  { id: 'work', label: 'Repair work is complete' },
  { id: 'collect', label: 'Vehicle is ready for collection' },
] as const;

/** Hand-back confirmation: two required ticks, optional note, one Idempotency-Key per intent. */
export default function ReadyReturnSheet({ jobId, open, onClose }: ReadyReturnSheetProps) {
  const titleId = useId();
  const noteId = useId();
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const refresh = useRefreshJob(jobId);
  const ready = useVendorMutation<unknown, { note?: string }>({
    mutationFn: (body, { idempotencyKey }) =>
      vendorApi.send('POST', `/api/vendor/jobs/${encodeURIComponent(jobId)}/ready-return`, body, { idempotencyKey }),
    onSuccess: async () => {
      toast.success("Goldbell's traffic team has been notified");
      onClose();
      await refresh();
    },
  });
  const allTicked = CHECKS.every((c) => ticked[c.id]);

  return (
    <Dialog isOpen={open} onClose={onClose} variant="sheet-bottom" size="md" ariaLabelledBy={titleId} blockBackdropClose={ready.isPending}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (allTicked && !ready.isPending) ready.mutate({ note: note.trim() || undefined });
        }}
      >
        <div className="border-b-[3px] border-primary bg-charcoal px-5 py-4 text-cream">
          <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-primary">Hand back</p>
          <h2 id={titleId} className="font-display text-2xl font-medium">Ready to Return</h2>
          <p className="mt-1 text-mobile-support text-neutral-300">Goldbell&apos;s traffic team will arrange collection.</p>
        </div>
        <fieldset className="px-5 pt-4">
          <legend className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Confirm both</legend>
          {CHECKS.map((c) => (
            <label key={c.id} className="mt-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-warm-border px-3 transition-colors hover:border-charcoal has-[:checked]:border-success has-[:checked]:bg-[var(--status-success-bg)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-charcoal">
              <input
                type="checkbox"
                required
                checked={ticked[c.id] ?? false}
                onChange={(e) => setTicked({ ...ticked, [c.id]: e.target.checked })}
                className="size-5 accent-[var(--color-success)]"
              />
              <span className="text-mobile-body text-charcoal">{c.label}</span>
            </label>
          ))}
        </fieldset>
        <div className="px-5 pt-4">
          <label htmlFor={noteId} className="block text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
            Note <span className="font-normal normal-case tracking-normal text-neutral-500">(optional)</span>
          </label>
          <textarea
            id={noteId}
            rows={2}
            maxLength={MAX_NOTES}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-2 block w-full rounded-md border border-neutral-500 bg-surface-raised px-3 py-2 text-mobile-body text-charcoal hover:border-charcoal focus-visible:border-charcoal focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--color-primary)]"
          />
          <div className="mt-3">
            <OfflineNotice offline={ready.offline} pending={ready.isPending} onRetry={ready.retryLast} />
            <FormAlert message={ready.isError && !ready.offline ? ready.error.message : null} />
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-warm-border px-5 py-4 mt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={ready.isPending}
            className="h-12 rounded-md border border-charcoal px-5 text-mobile-body font-semibold text-charcoal transition-colors hover:bg-command-hover-bg active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal disabled:opacity-50"
          >
            Not yet
          </button>
          <div className="sm:w-64">
            <SubmitButton pending={ready.isPending} disabled={!allTicked} pendingLabel="Notifying…">Confirm Ready to Return</SubmitButton>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
