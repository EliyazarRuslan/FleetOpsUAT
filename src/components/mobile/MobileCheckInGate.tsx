'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';

interface MobileCheckInGateProps {
  jobId: string;
  jobLabel?: string;
  onCheckedIn: () => void;
}

/**
 * Runner check-in gate shown before a mobile assignment form. Check-in is
 * automatic — the mobile account login is the identity gate (the per-job
 * 4-digit PIN was retired 2026-07-28, and the admin Set PIN flow removed
 * 2026-07-30). On success the job flips to IN_PROGRESS and a check-in event
 * lands in the CCE "Runner Progress" panel; on failure a retry is offered.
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
        await mobileApi.post(`/api/mobile/assignments/${jobId}/check-in`, {});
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
      await mobileApi.post(`/api/mobile/assignments/${jobId}/check-in`, {});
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

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="card flex w-full max-w-sm flex-col items-center gap-5 p-6 text-center">
        <div>
          <p className="label-th text-[var(--color-primary-dark)]">
            CCR/SRT Check-in
          </p>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-neutral-900">
            Check in to start
          </h2>
          {jobLabel ? (
            <p className="mt-1 text-sm text-neutral-500">{jobLabel}</p>
          ) : null}
        </div>

        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>

        <Button
          type="button"
          variant="primary"
          size="lg"
          loading={submitting}
          disabled={submitting}
          onClick={retry}
          className="w-full justify-center"
        >
          {submitting ? 'Checking in…' : 'Retry check-in'}
        </Button>
      </div>
    </div>
  );
}
