'use client';

// Debounced autosave of one section's condition through the offline queue
// (kind `vehicle-condition`, latest wins per voucher + section). Nothing is
// sent for the state the block opened with — only for changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { saveConditionOrQueue, type ConditionPayload } from '@/lib/offline/vehicleCondition';

export const AUTOSAVE_DEBOUNCE_MS = 1200;

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'queued' | 'locked' | 'error';

type Saver = typeof saveConditionOrQueue;

/** How a save ended: on the server or safely queued (`ok`), or refused with the reason to show. */
export type SaveOutcome = { ok: true } | { ok: false; reason: string };

const SAVED: SaveOutcome = { ok: true };
const CHANGED_ELSEWHERE = 'it was changed on another phone. Reload the voucher and try again.';
const refusal = (err: unknown): string => (err instanceof MobileApiError && err.message ? err.message : 'the server did not accept it. Try again.');

interface Options {
  voucherId: string;
  sectionKey: string;
  payload: ConditionPayload;
  enabled: boolean;
  /** Injected in tests. */
  save?: Saver;
  /** The server's copy after a live save — the caller reconciles carried marks. */
  onSaved?: (condition: unknown) => void;
}

/**
 * Key of the CCR's content (readings, marks, remarks) — not `capturedAt` or
 * GPS: a fresh GPS fix alone never sends a save (it rides along with the next
 * real change, and is flushed before a signature).
 */
const signature = (p: ConditionPayload) => JSON.stringify({ ...p, capturedAt: undefined, gps: undefined });

export function useConditionAutosave({ voucherId, sectionKey, payload, enabled, save = saveConditionOrQueue, onSaved }: Options) {
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const latest = useRef(payload);
  const lastSent = useRef<string | null>(null);
  const primed = useRef(false);
  /** A change is waiting out its debounce window. */
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sig = signature(payload);

  const send = useCallback(async (force = false): Promise<SaveOutcome> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = false;
    const body = latest.current;
    const key = signature(body);
    if (!force && key === lastSent.current) return SAVED;
    lastSent.current = key;
    setStatus('saving');
    try {
      const result = await save(voucherId, sectionKey, body, force ? { beforeSign: true } : {});
      setStatus(result.status === 'conflict' ? 'error' : result.status);
      if (result.status === 'saved') onSavedRef.current?.(result.data.condition);
      if (result.status !== 'conflict') return SAVED;
      console.error('[vehicle-condition] save conflict', result.code);
      return { ok: false, reason: CHANGED_ELSEWHERE };
    } catch (err) {
      console.error('[vehicle-condition] save failed', err);
      lastSent.current = null;
      setStatus('error');
      return { ok: false, reason: refusal(err) };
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
   * Save now (before a signature) — resolves once the save is sent or queued,
   * with how it ended: a refused save must stop the signature (the server
   * would only answer that the stage has no readings).
   * `next` replaces the payload first (e.g. with the signature-time GPS).
   */
  const flush = useCallback(async (next?: ConditionPayload): Promise<SaveOutcome> => {
    if (next) latest.current = next;
    // Forced: the signature-time GPS must reach the server even when nothing else changed.
    return enabled ? send(true) : SAVED;
  }, [enabled, send]);

  return { status, flush };
}
