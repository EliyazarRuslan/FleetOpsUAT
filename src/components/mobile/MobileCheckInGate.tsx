'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { MobileApiError } from '@/lib/mobile/client';
import { checkInOrQueue } from '@/lib/offline/jobStart';

interface MobileCheckInGateProps {
  jobId: string;
  jobLabel?: string;
  onCheckedIn: () => void;
}

/**
 * Runner check-in gate shown before a mobile assignment form. Check-in is
 * automatic — the mobile account login is the identity gate (the per-job
 * 4-digit PIN was retired 2026-07-28, and the admin Set PIN flow removed
 * 2026-07-30). On success (sent, or queued while offline — Module G) the job
 * flips to IN_PROGRESS and a check-in event lands in the CCE "Runner
 * Progress" panel (on replay, for a check-in queued offline); a server
 * rejection (e.g. 403 for a non-assigned SRT) offers a retry.
 */
export default function MobileCheckInGate({
  jobId,
  jobLabel,
  onCheckedIn,
}: MobileCheckInGateProps) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Held in a ref so the mount effect below depends on `jobId` alone — the
  // page passes an inline arrow for `onCheckedIn`, and depending on it would
  // re-run the effect (and cancel the in-flight attempt) on every parent
  // re-render, which can otherwise leave the gate hung on "Checking in…"
  // forever if a re-render lands while `checkInOrQueue` is still pending.
  const onCheckedInRef = useRef(onCheckedIn);
  useEffect(() => {
    onCheckedInRef.current = onCheckedIn;
  }, [onCheckedIn]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Sent now, or queued for replay when offline — either way the form
        // opens; the report itself is queue-aware too (useBreakdownReport).
        await checkInOrQueue(jobId);
        if (!cancelled) onCheckedInRef.current();
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof MobileApiError ? err.message : 'Check-in failed. Please try again.',
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  async function retry(): Promise<void> {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      // Sent now, or queued for replay when offline — either way the form
      // opens; the report itself is queue-aware too (useBreakdownReport).
      await checkInOrQueue(jobId);
      onCheckedInRef.current();
    } catch (err) {
      setError(
        err instanceof MobileApiError ? err.message : 'Check-in failed. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!error) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <p className="text-sm text-neutral-500">Checking in…</p>
      </div>
    );
  }

  // Check-in is automatic, so the only thing left to say here is that it
  // didn't land — no "check in to start" call to action.
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-10">
      <EmptyState
        tone="error"
        title="Couldn't load job"
        description={
          <>
            {error}
            {jobLabel ? <span className="mt-1 block text-neutral-400">{jobLabel}</span> : null}
          </>
        }
        action={
          <Button
            type="button"
            variant="primary"
            size="lg"
            loading={submitting}
            disabled={submitting}
            onClick={retry}
          >
            {submitting ? 'Retrying…' : 'Try again'}
          </Button>
        }
        className="w-full max-w-sm"
      />
    </div>
  );
}
