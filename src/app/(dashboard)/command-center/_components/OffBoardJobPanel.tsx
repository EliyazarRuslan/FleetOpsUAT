'use client';

import type { ComponentProps } from 'react';
import JobDetailPanel from './JobDetailPanel';

type OffBoardJobPanelProps = Omit<ComponentProps<typeof JobDetailPanel>, 'jobId'> & { jobId: string | null; onClose: () => void };

/** A `?job=` deep link (top-bar search) to a job that is not on the board:
 *  completed, cancelled or outside the window. Shows its full detail inline;
 *  renders nothing without a job. */
export default function OffBoardJobPanel({ jobId, onClose, handleSave, setSendTarget }: OffBoardJobPanelProps) {
  if (!jobId) return null;
  return (
    <section aria-labelledby="opened-from-search-heading" className="cc-offboard overflow-hidden rounded-lg border border-warm-border bg-surface-raised">
      <div className="flex items-center justify-between gap-3 border-b border-warm-border px-4 py-2">
        <h2 id="opened-from-search-heading" className="text-sm font-semibold text-ink">Opened from search</h2>
        <button
          type="button"
          onClick={onClose}
          className="interactive rounded-sm px-2 py-1 text-xs font-semibold text-ink hover:bg-[var(--color-muted-bg)]"
        >
          Close
        </button>
      </div>
      <JobDetailPanel key={jobId} jobId={jobId} handleSave={handleSave} setSendTarget={setSendTarget} />
    </section>
  );
}
