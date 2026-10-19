'use client';

import { useState } from 'react';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { VendorJobDetail } from '../../../_lib/types';
import { jobStateOf } from '../_lib/jobState';
import AuthorisedBanner from './AuthorisedBanner';
import QuoteEditorSlot from './quote-editor/QuoteEditorSlot';
import ReadyReturnSheet from './ReadyReturnSheet';
import SupplementaryButton from './SupplementaryButton';

/** The job's money column: status banner, the original quote, any additional quote. */
export default function JobQuotes({ jobId, job }: { jobId: string; job: VendorJobDetail }) {
  const state = jobStateOf(job);
  const [readyOpen, setReadyOpen] = useState(false);
  return (
    <div className="flex flex-col gap-5">
      {state.completed && <CompletedBanner at={state.readyAt} />}
      {!state.completed && state.authorised && state.original && (
        <AuthorisedBanner
          jobId={jobId}
          original={state.original}
          readyBlockedReason={state.readyBlockedReason}
          onReadyReturn={() => setReadyOpen(true)}
        />
      )}
      <div data-slot="quote-editor">
        <QuoteEditorSlot jobId={jobId} quotation={state.original} readOnly={state.completed} />
      </div>
      {state.supplementary && (
        <QuoteEditorSlot jobId={jobId} quotation={state.supplementary} title="Additional quote" readOnly={state.completed} />
      )}
      {state.canAddSupplementary && <SupplementaryButton jobId={jobId} approvedSubtotal={job.approvedSubtotal} />}
      {state.authorised && !state.completed && (
        <ReadyReturnSheet jobId={jobId} open={readyOpen} onClose={() => setReadyOpen(false)} />
      )}
    </div>
  );
}

function CompletedBanner({ at }: { at: string | null }) {
  return (
    <section aria-labelledby="completed-heading" className="flex items-center gap-3 rounded-lg border-l-4 border-success bg-[var(--status-success-bg)] px-5 py-4">
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success text-surface-raised">✓</span>
      <div>
        <h2 id="completed-heading" className="font-display text-xl font-medium text-charcoal">Ready to return</h2>
        <p className="text-mobile-support text-neutral-600">
          Goldbell&apos;s traffic team has been notified{at ? <> · <time dateTime={at} className="font-mono tabular-nums">{fmtSgDateTime(at)}</time></> : null}.
        </p>
      </div>
    </section>
  );
}
