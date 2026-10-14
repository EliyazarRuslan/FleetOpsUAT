'use client';

import { useState } from 'react';
import Link from 'next/link';
import { countEvidence, evidenceTotal, photoCount, photosFor, type EvidenceMatch } from '@/lib/mobile/evidence';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';
import { useNow } from '@/lib/mobile/useNow';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import EvidenceWord from './EvidenceWord';

/**
 * Photos for this record that are still in the phone's queue — on the
 * phone, uploading, or needing a retry — with a retry where the queue
 * supports it and a way to Sync. Renders nothing once everything is sent.
 */
export default function JobEvidenceStatus({ matches }: { matches: readonly EvidenceMatch[] }) {
  const { items, online, retryItem } = useOfflineQueue();
  const now = useNow();
  const [retrying, setRetrying] = useState(false);
  const queued = photosFor(items, matches);
  const counts = countEvidence(queued, now);
  if (evidenceTotal(counts) === 0) return null;

  const retryFailed = async () => {
    setRetrying(true);
    try {
      // Each retry chains behind any running flush (see useOfflineQueue), so
      // these never send concurrently.
      await Promise.all(queued.filter((i) => i.failed).map((i) => retryItem(i.id)));
    } catch (err) {
      console.error('[evidence] retry failed', err);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div role="status" className="mb-3 flex flex-col gap-2 rounded-lg bg-[var(--color-surface)] px-3 py-2.5">
      <p className="m-0 text-mobile-support font-semibold text-charcoal">
        {photoCount(evidenceTotal(counts))} for this job not received yet
      </p>
      <div className="flex flex-wrap gap-1.5">
        {counts.onPhone > 0 && <EvidenceWord word={EVIDENCE_STATUS['on-phone']} count={counts.onPhone} />}
        {counts.uploading > 0 && <EvidenceWord word={EVIDENCE_STATUS.uploading} count={counts.uploading} />}
        {counts.needsRetry > 0 && <EvidenceWord word={EVIDENCE_STATUS['needs-retry']} count={counts.needsRetry} />}
      </div>
      <div className="flex flex-wrap gap-2">
        {counts.needsRetry > 0 && online && (
          <button
            type="button"
            onClick={() => void retryFailed()}
            disabled={retrying}
            className="interactive inline-flex min-h-11 items-center rounded-full bg-charcoal px-4 text-mobile-support font-semibold text-white disabled:opacity-60"
          >
            {retrying ? 'Retrying…' : 'Retry now'}
          </button>
        )}
        <Link
          href="/m/sync"
          className="interactive inline-flex min-h-11 items-center rounded-full border border-[var(--color-warm-border)] px-4 text-mobile-support font-semibold text-charcoal"
        >
          Open Sync
        </Link>
      </div>
    </div>
  );
}
