'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; error boundaries cannot export metadata

import Link from 'next/link';
import { useEffect, useLayoutEffect } from 'react';
import { clearLook } from '@/lib/theme/dom';
import { isChunkLoadError, reloadForStaleChunks } from '@/lib/chunkErrorRecovery';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useLayoutEffect(clearLook, []);
  const staleBundle = isChunkLoadError(error);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      console.error('App error:', error);
    }
    if (staleBundle) reloadForStaleChunks();
  }, [error, staleBundle]);

  const handleRetry = () => {
    if (staleBundle) {
      reloadForStaleChunks();
      return;
    }
    reset();
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-surface px-4">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-red-100 text-red-600">
          <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <h1 className="text-2xl font-semibold text-charcoal">Something went wrong</h1>
        <p className="mt-2 text-sm text-neutral-500">
          {staleBundle
            ? 'The app was updated — refreshing to load the latest version…'
            : error.message || 'An unexpected error occurred. Please try again.'}
        </p>
        {error.digest && (
          <p className="mt-2 text-xs text-neutral-400 tabular-nums">Ref: {error.digest}</p>
        )}
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-center gap-2">
          <Link
            href="/command-center"
            className="min-h-[40px] inline-flex items-center justify-center rounded-md border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          >
            Back to Command Center
          </Link>
          <button
            type="button"
            onClick={handleRetry}
            className="min-h-[40px] inline-flex items-center justify-center rounded-md bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          >
            {staleBundle ? 'Refresh now' : 'Try again'}
          </button>
        </div>
      </div>
    </div>
  );
}
