'use client';

import { useEffect } from 'react';
import { isChunkLoadError, reloadForStaleChunks } from '@/lib/chunkErrorRecovery';

/**
 * After a production redeploy, phones may still run an old JS bundle that
 * references deleted chunk files. Detect that failure and hard-reload once.
 */
export default function ChunkErrorRecovery(): null {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      if (isChunkLoadError(event.error ?? event.message)) {
        reloadForStaleChunks();
      }
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      if (isChunkLoadError(event.reason)) {
        event.preventDefault();
        reloadForStaleChunks();
      }
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
