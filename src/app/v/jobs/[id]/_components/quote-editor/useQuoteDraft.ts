'use client';

// Draft autosave (spec §16): 1.5 s after the last change, PATCH action:'draft'
// with the quote's revision. Drafts never bump the revision. A 409 means the
// quote moved on elsewhere — autosave stops for good and the editor shows a
// reload banner; typed content stays in component state. Any other failure
// retries every RETRY_MS with the latest content.
import { useEffect, useRef, useState } from 'react';
import { VendorApiError, vendorApi } from '@/lib/vendorPortal/client';
import { toDraftLines, type EditorLine } from './editorModel';

export const AUTOSAVE_DEBOUNCE_MS = 1500;
export const AUTOSAVE_RETRY_MS = 5000;

export type DraftStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  | { kind: 'error' }
  | { kind: 'conflict'; message: string };

interface Options {
  quotationId: number;
  revision: number;
  lines: readonly EditorLine[];
  /** Only while the quote accepts drafts (AWAITING_VENDOR / REJECTED / WITHDRAWN). */
  enabled: boolean;
}

export function useQuoteDraft({ quotationId, revision, lines, enabled }: Options): DraftStatus {
  const payload = JSON.stringify(toDraftLines(lines));
  const [status, setStatus] = useState<DraftStatus>({ kind: 'idle' });
  const [retryTick, setRetryTick] = useState(0);
  // Content already on the server (starts as what was loaded — nothing to save yet).
  const savedRef = useRef(payload);
  const stopped = status.kind === 'conflict';

  useEffect(() => {
    if (!enabled || stopped || payload === savedRef.current) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setStatus({ kind: 'saving' });
      try {
        const res = await vendorApi.send<{ revision: number; savedAt: string }>(
          'PATCH',
          `/api/vendor/quotations/${quotationId}`,
          { action: 'draft', lines: JSON.parse(payload), expectedRevision: revision },
        );
        if (cancelled) return;
        savedRef.current = payload;
        setStatus({ kind: 'saved', at: res.savedAt });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof VendorApiError && err.status === 409) {
          setStatus({ kind: 'conflict', message: err.message });
          return;
        }
        setStatus({ kind: 'error' });
      }
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [payload, enabled, stopped, quotationId, revision, retryTick]);

  // After a failed save, try again with whatever is on screen by then.
  const failed = status.kind === 'error';
  useEffect(() => {
    if (!failed) return;
    const t = setTimeout(() => setRetryTick((n) => n + 1), AUTOSAVE_RETRY_MS);
    return () => clearTimeout(t);
  }, [failed, retryTick]);

  return status;
}
