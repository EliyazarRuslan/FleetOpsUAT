'use client';

import { useEffect } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { isChunkLoadError, reloadForStaleChunks } from '@/lib/chunkErrorRecovery';

/**
 * Error boundary for the mobile app shell. Surfaces the real error message
 * instead of a blank white screen so failures on a phone are diagnosable.
 */
export default function MobileAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const staleBundle = isChunkLoadError(error);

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
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <EmptyState
        tone="error"
        icon={
          <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
        }
        title="Something broke on this screen"
        description={
          <>
            <span className="block break-words rounded-lg bg-neutral-100 px-3 py-2 text-left font-mono text-xs text-red-700">
              {staleBundle
                ? 'The app was updated — refreshing to load the latest version…'
                : error.message || 'Unknown error'}
            </span>
            {error.digest && (
              <span className="mt-1 block text-[11px] text-neutral-400">ref: {error.digest}</span>
            )}
          </>
        }
        action={
          <div className="flex gap-2">
            <Button size="md" onClick={handleRetry}>
              {staleBundle ? 'Refresh now' : 'Try again'}
            </Button>
            <Button
              variant="command"
              size="md"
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
