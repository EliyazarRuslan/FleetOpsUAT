'use client';

// Debounced autosave of one section's condition through the offline queue
// (kind `vehicle-condition`, latest wins per voucher + section). Nothing is
// sent for the state the block opened with — only for changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { saveConditionOrQueue, type ConditionPayload } from '@/lib/offline/vehicleCondition';

export const AUTOSAVE_DEBOUNCE_MS = 1200;

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'queued' | 'locked' | 'error';

type Saver = typeof saveConditionOrQueue;

interface Options {
  voucherId: string;
  sectionKey: string;
  payload: ConditionPayload;
  enabled: boolean;
  /** Injected in tests. */
  save?: Saver;
}

/** Key of everything but `capturedAt` — a payload "changed" only when its content did. */
const signature = (p: ConditionPayload) => JSON.stringify({ ...p, capturedAt: undefined });

export function useConditionAutosave({ voucherId, sectionKey, payload, enabled, save = saveConditionOrQueue }: Options) {
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const latest = useRef(payload);
  const lastSent = useRef<string | null>(null);
  const primed = useRef(false);
  /** A change is waiting out its debounce window. */
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sig = signature(payload);

  const send = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = false;
    const body = latest.current;
    const key = signature(body);
    if (key === lastSent.current) return;
    lastSent.current = key;
    setStatus('saving');
    try {
      const result = await save(voucherId, sectionKey, body);
      setStatus(result.status === 'conflict' ? 'error' : result.status);
      if (result.status === 'conflict') console.error('[vehicle-condition] save conflict', result.code);
    } catch (err) {
      console.error('[vehicle-condition] save failed', err);
      lastSent.current = null;
      setStatus('error');
    }
  }, [save, sectionKey, voucherId]);

  useEffect(() => {
    latest.current = payload;
    if (!primed.current) {
      // First render: what we opened with is already stored somewhere.
      primed.current = true;
      lastSent.current = sig;
      return;
    }
    if (!enabled || sig === lastSent.current) return;
    pending.current = true;
    const t = setTimeout(() => void send(), AUTOSAVE_DEBOUNCE_MS);
    timer.current = t;
    return () => clearTimeout(t);
  }, [enabled, payload, send, sig]);

  // Leaving the screen with a change still in its debounce window: send it now.
  useEffect(() => () => {
    if (pending.current) void send();
  }, [send]);

  /**
   * Save now (before a signature) — resolves once the save is sent or queued.
   * `next` replaces the payload first (e.g. with the signature-time GPS).
   */
  const flush = useCallback(async (next?: ConditionPayload) => {
    if (next) latest.current = next;
    if (enabled) await send();
  }, [enabled, send]);

  return { status, flush };
}
