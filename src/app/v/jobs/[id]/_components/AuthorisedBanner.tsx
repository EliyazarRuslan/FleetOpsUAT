'use client';

import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { vendorApi } from '@/lib/vendorPortal/client';
import { useVendorMutation } from '@/lib/vendorPortal/useVendorMutation';
import OfflineNotice from '../../../_components/OfflineNotice';
import { addDaysIso, fmtIsoDate, todaySg } from '@/lib/sgTime';
import type { VendorQuotationDto } from '../../../_lib/types';
import { readyDateOf } from '../_lib/jobState';

const MAX_READY_DAYS = 90;

interface AuthorisedBannerProps {
  jobId: string;
  original: VendorQuotationDto;
  /** Why Ready to Return is unavailable (e.g. an additional quote is pending), or null. */
  readyBlockedReason: string | null;
  onReadyReturn: () => void;
}

/** Green-light band for an approved job: proceed, set an estimated ready date, mark Ready to Return. */
export default function AuthorisedBanner({ jobId, original, readyBlockedReason, onReadyReturn }: AuthorisedBannerProps) {
  const saved = readyDateOf(original.estimatedReadyAt);
  const reasonId = useId();
  return (
    <section aria-labelledby="authorised-heading" className="overflow-hidden rounded-lg border border-success/40 bg-surface-raised shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-3 border-b-[3px] border-success bg-[var(--status-success-bg)] px-5 py-3">
        <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-success text-surface-raised">✓</span>
        <div>
          <h2 id="authorised-heading" className="font-display text-xl font-medium text-charcoal">Authorised — you may proceed</h2>
          {saved && <p className="text-mobile-support text-neutral-600">You expect it ready on <strong className="font-semibold text-charcoal">{fmtIsoDate(saved)}</strong>.</p>}
        </div>
      </div>
      <div className="flex flex-col gap-5 px-5 py-4 sm:flex-row sm:items-end sm:justify-between">
        <ReadyDateForm jobId={jobId} original={original} saved={saved} />
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          <button
            type="button"
            onClick={() => {
              if (!readyBlockedReason) onReadyReturn();
            }}
            aria-disabled={readyBlockedReason !== null}
            aria-describedby={readyBlockedReason ? reasonId : undefined}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-primary px-5 text-mobile-body font-semibold text-charcoal transition-colors hover:bg-primary-dark active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-primary aria-disabled:active:translate-y-0"
          >
            Ready to Return <span aria-hidden>→</span>
          </button>
          {readyBlockedReason && <p id={reasonId} className="text-mobile-label text-neutral-600">{readyBlockedReason}</p>}
        </div>
      </div>
    </section>
  );
}

function ReadyDateForm({ jobId, original, saved }: { jobId: string; original: VendorQuotationDto; saved: string }) {
  const id = useId();
  // null = untouched, so the input follows the saved date until the vendor edits it.
  const [edited, setEdited] = useState<string | null>(null);
  const value = edited ?? saved;
  const queryClient = useQueryClient();
  const today = todaySg();
  const save = useVendorMutation<VendorQuotationDto, string | null>({
    mutationFn: (date) =>
      vendorApi.send<VendorQuotationDto>('PATCH', `/api/vendor/quotations/${original.id}/estimated-ready`, {
        estimatedReadyAt: date, expectedRevision: original.revision,
      }),
    onSuccess: async () => {
      setEdited(null);
      await queryClient.invalidateQueries({ queryKey: ['vendor', 'job', jobId] });
    },
  });
  const changed = value !== saved;
  return (
    <div>
      <label htmlFor={id} className="block text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
        Estimated ready date <span className="font-normal normal-case tracking-normal text-neutral-500">(optional)</span>
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          id={id}
          type="date"
          min={today}
          max={addDaysIso(today, MAX_READY_DAYS)}
          value={value}
          onChange={(e) => setEdited(e.target.value)}
          className="h-11 w-full rounded-md border border-neutral-500 bg-surface-raised px-3 font-mono min-[400px]:w-auto text-mobile-body tabular-nums text-charcoal hover:border-charcoal focus:border-charcoal focus:outline-none focus:shadow-[0_0_0_3px_var(--color-primary)]"
        />
        <button
          type="button"
          disabled={!changed || save.isPending}
          onClick={() => save.mutate(value || null)}
          className="h-11 shrink-0 rounded-md bg-charcoal px-4 text-mobile-support font-semibold text-cream transition-colors hover:bg-charcoal-light active:bg-charcoal-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal disabled:cursor-not-allowed disabled:opacity-40"
        >
          {save.isPending ? 'Saving…' : 'Save date'}
        </button>
        {saved && (
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
            className="h-11 shrink-0 px-2 text-mobile-support font-semibold text-neutral-600 underline-offset-4 hover:text-charcoal hover:underline focus-visible:outline-2 focus-visible:outline-charcoal"
          >
            Clear
          </button>
        )}
      </div>
      <div className="mt-2 empty:hidden">
        <OfflineNotice offline={save.offline} pending={save.isPending} onRetry={save.retryLast} />
      </div>
      {save.isError && !save.offline && <p role="alert" className="mt-1 text-mobile-label font-medium text-[var(--status-danger-fg)]">{save.error.message}</p>}
    </div>
  );
}
