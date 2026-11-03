'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';

export type SsoPhase = 'working' | 'slow' | 'error';

interface SsoStatusProps {
  phase: SsoPhase;
  /** Human reason shown in the error phase. */
  error?: string;
  /** Recovery action — re-run the exchange, or restart Microsoft sign-in. */
  onRetry: () => void;
  retryLabel?: string;
}

const COPY: Record<SsoPhase, { title: string; detail: string }> = {
  working: { title: 'Finishing sign-in…', detail: 'Connecting your Microsoft account to FleetOps.' },
  slow: {
    title: 'Still finishing sign-in…',
    detail: 'This is taking longer than usual. Check your signal, then try again.',
  },
  error: { title: 'Sign-in did not finish', detail: 'Nothing was changed. Try again, or sign in with your email.' },
};

/**
 * Human status for the SSO landing screens: what is happening, and — when it
 * stalls or fails — a retry plus the password fallback, never a bare spinner.
 */
export default function SsoStatus({ phase, error, onRetry, retryLabel = 'Try again' }: SsoStatusProps) {
  const copy = COPY[phase];
  const busy = phase === 'working';
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-16 text-center">
      {phase !== 'error' && <Spinner size="lg" />}
      <div role={phase === 'error' ? 'alert' : 'status'} aria-live="polite" className="flex flex-col gap-1">
        <h1 className="crm-heading m-0">{copy.title}</h1>
        <p className="text-mobile-support text-neutral-600">{copy.detail}</p>
        {phase === 'error' && error && (
          <p className="text-mobile-support font-medium text-[var(--color-danger)]">{error}</p>
        )}
      </div>
      {!busy && (
        <div className="flex w-full max-w-xs flex-col gap-2">
          <Button size="lg" className="w-full text-mobile-body" onClick={onRetry}>
            {retryLabel}
          </Button>
          <Link
            href="/m/login"
            className="interactive inline-flex min-h-12 items-center justify-center rounded-lg text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
          >
            Sign in with email instead
          </Link>
        </div>
      )}
    </main>
  );
}
