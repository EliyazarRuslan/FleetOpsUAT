'use client';

import { useEffect } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { isChunkLoadError, reloadForStaleChunks } from '@/lib/chunkErrorRecovery';

/** Friendly copy for the mobile error boundary — never the raw message or stack. */
function mobileErrorCopy(staleBundle: boolean): { title: string; description: string; retry: string } {
  if (staleBundle) {
    return {
      title: 'The app was updated',
      description: 'Loading the latest version now. Work saved on this phone is kept.',
      retry: 'Refresh now',
    };
  }
  return {
    title: 'This screen could not load',
    description: 'Work saved on this phone is kept. Try again, or go back to your jobs.',
    retry: 'Try again',
  };
}

/**
 * Error boundary for the mobile app shell: a plain-language message with
 * Retry and Back to jobs. The real error goes to the console (and its digest
 * is shown as a short reference for the office), never as stack text.
 */
export default function MobileAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const staleBundle = isChunkLoadError(error);
  const copy = mobileErrorCopy(staleBundle);

  useEffect(() => {
    console.error('[m/app error]', error);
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
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-16">
      <EmptyState
        tone="error"
        icon={
          <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
        }
        title={copy.title}
        description={
          <>
            <span className="block text-mobile-support text-neutral-600">{copy.description}</span>
            {error.digest && (
              <span className="mt-2 block text-mobile-label text-neutral-500">Reference for the office: {error.digest}</span>
            )}
          </>
        }
        action={
          <div className="flex w-full flex-col gap-2">
            <Button size="lg" className="w-full text-mobile-body" onClick={handleRetry}>
              {copy.retry}
            </Button>
            <Button
              variant="command"
              size="lg"
              className="w-full text-mobile-body"
              onClick={() => { window.location.href = '/m/assignments'; }}
            >
              Back to jobs
            </Button>
          </div>
        }
        className="w-full max-w-sm"
      />
    </div>
  );
}
