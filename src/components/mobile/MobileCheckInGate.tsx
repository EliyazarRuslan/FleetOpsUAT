'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';

interface MobileCheckInGateProps {
  jobId: string;
  jobLabel?: string;
  onCheckedIn: () => void;
}

const PIN_LENGTH = 4;

/**
 * Runner check-in gate shown before a mobile assignment form. The CCR enters
 * their personal 4-digit PIN; on success the job flips to IN_PROGRESS and a
 * check-in event lands in the CCE "Runner Progress" panel.
 */
export default function MobileCheckInGate({
  jobId,
  jobLabel,
  onCheckedIn,
}: MobileCheckInGateProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Until the silent attempt resolves we don't know if a PIN is needed —
  // verified accounts (pin_verified_at set) check in without ever seeing
  // the PIN form.
  const [pinNeeded, setPinNeeded] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const attemptedRef = useRef(false);

  // Silent check-in attempt: succeeds outright for accounts that have
  // already verified their PIN once; otherwise the server answers
  // PIN_REQUIRED and we show the PIN form.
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
        if (err instanceof MobileApiError && err.message === 'PIN required') {
          setPinNeeded(true);
        } else {
          setPinNeeded(true);
          setError(
            err instanceof MobileApiError ? err.message : 'Check-in failed. Please try again.',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId, onCheckedIn]);

  useEffect(() => {
    if (pinNeeded) inputRef.current?.focus();
  }, [pinNeeded]);

  function handleChange(value: string): void {
    if (error) setError('');
    setPin(value.replace(/\D/g, '').slice(0, PIN_LENGTH));
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (submitting || pin.length !== PIN_LENGTH) return;

    setSubmitting(true);
    setError('');
    try {
      await mobileApi.post(`/api/mobile/assignments/${jobId}/check-in`, { pin });
      onCheckedIn();
    } catch (err) {
      setError(
        err instanceof MobileApiError
          ? err.message
          : 'Check-in failed. Please try again.',
      );
      setPin('');
      inputRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  }

  const ready = pin.length === PIN_LENGTH;

  if (!pinNeeded) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <p className="text-sm text-neutral-500">Checking in…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-10">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="card flex w-full max-w-sm flex-col items-center gap-5 p-6 text-center"
        aria-describedby={error ? 'check-in-error' : undefined}
      >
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
          <p className="mt-3 text-sm leading-relaxed text-neutral-500">
            Enter your personal 4-digit PIN to begin this job.
          </p>
        </div>

        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={PIN_LENGTH}
          value={pin}
          onChange={(e) => handleChange(e.target.value)}
          disabled={submitting}
          aria-label="4-digit check-in PIN"
          className={`h-16 w-44 rounded-xl border-2 bg-white text-center font-display text-3xl font-bold tracking-[0.5em] tabular-nums text-neutral-900 shadow-sm transition-colors focus:outline-none ${
            error
              ? 'border-red-400 focus:border-red-500'
              : pin
                ? 'border-[var(--color-primary)]'
                : 'border-neutral-200 focus:border-[var(--color-primary)]'
          }`}
        />

        {error ? (
          <p
            id="check-in-error"
            role="alert"
            className="text-sm font-medium text-red-600"
          >
            {error}
          </p>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={submitting}
          disabled={!ready || submitting}
          className="w-full justify-center"
        >
          {submitting ? 'Checking in…' : 'Check in'}
        </Button>
      </form>
    </div>
  );
}
