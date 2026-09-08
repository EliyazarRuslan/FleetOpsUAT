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
 * Progress" panel; a server rejection (e.g. 403 for a non-assigned SRT)
 * offers a retry.
 */
export default function MobileCheckInGate({
  jobId,
  jobLabel,
  onCheckedIn,
}: MobileCheckInGateProps) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const attemptedRef = useRef(false);

  useEffect(() => {
    if (attemptedRef.current) return;
    attemptedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        // Sent now, or queued for replay when offline — either way the form
        // opens; the report itself is queue-aware too (useBreakdownReport).
        await checkInOrQueue(jobId);
        if (!cancelled) onCheckedIn();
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
  }, [jobId, onCheckedIn]);

  async function retry(): Promise<void> {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      // Sent now, or queued for replay when offline — either way the form
      // opens; the report itself is queue-aware too (useBreakdownReport).
      await checkInOrQueue(jobId);
      onCheckedIn();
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
