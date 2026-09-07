'use client';

/**
 * One-shot cross-navigation toast (Phase 2b Task 5 — Module G).
 *
 * A photo the server permanently refuses is durably parked under `/m/sync`
 * (see `photoUpload.ts`) while the form that picked it up still navigates
 * away as normal — until now that refusal only reached the console. `setFlash`
 * stashes a message right before navigating; the destination screen's
 * `FlashToast` reads-and-removes it once via `useFlashMessage`.
 *
 * sessionStorage (not localStorage, not the offline queue's IndexedDB): this
 * is scoped to the current tab's session, never meant to survive a fresh app
 * open or sync across tabs, and is read back synchronously on the very next
 * render — no offline durability requirement here.
 */
import { useState } from 'react';
import { usePathname } from 'next/navigation';

const FLASH_KEY = 'fleetops_flash';
const MAX_AGE_MS = 60_000;

export type FlashTone = 'info' | 'warning';

export interface FlashMessage {
  message: string;
  tone: FlashTone;
}

interface StoredFlash extends FlashMessage {
  at: number;
}

function isFlashTone(value: unknown): value is FlashTone {
  return value === 'info' || value === 'warning';
}

/**
 * `takeFlash()` runs on every route change, so a broken sessionStorage (quota
 * exceeded, private-mode lockout, malformed value left by a previous version)
 * would otherwise spam the console once per navigation for the rest of the
 * page's lifetime. Log it once and stay quiet after that.
 */
let warned = false;
function logStorageErrorOnce(context: string, err: unknown): void {
  if (warned) return;
  warned = true;
  console.error(`[flash] ${context}`, err);
}

/** Stash a one-shot message for the next screen to pick up. Never throws. */
export function setFlash(message: string, tone: FlashTone): void {
  if (typeof window === 'undefined') return;
  try {
    const entry: StoredFlash = { message, tone, at: Date.now() };
    window.sessionStorage.setItem(FLASH_KEY, JSON.stringify(entry));
  } catch (err) {
    logStorageErrorOnce('failed to write flash message', err);
  }
}

/**
 * Read-and-remove the pending flash message, if any. An entry older than
 * {@link MAX_AGE_MS} (e.g. left over from a tab that sat idle) is discarded
 * rather than surfaced. Never throws — a malformed stored value is treated as
 * absent.
 */
export function takeFlash(): FlashMessage | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(FLASH_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(FLASH_KEY);

    const parsed = JSON.parse(raw) as Partial<StoredFlash>;
    if (
      typeof parsed.message !== 'string' ||
      !parsed.message ||
      !isFlashTone(parsed.tone) ||
      typeof parsed.at !== 'number' ||
      Date.now() - parsed.at > MAX_AGE_MS
    ) {
      return null;
    }
    return { message: parsed.message, tone: parsed.tone };
  } catch (err) {
    logStorageErrorOnce('failed to read flash message', err);
    return null;
  }
}

interface FlashReadState {
  pathname: string | null;
  flash: FlashMessage | null;
}

/**
 * Re-reads the flash on mount and on every route change, so a message set
 * just before navigating surfaces on the destination screen exactly once —
 * a later, unrelated visit to any page never resurfaces it.
 *
 * Reads during render rather than in an effect (React's "adjusting state
 * when a prop changes" pattern) — `takeFlash()` must run exactly once per
 * pathname, and an effect would need a second render just to apply a value
 * this can compute inline.
 *
 * The lazy `useState` initializer runs during the client render, so this must
 * only be mounted after the auth/hydration gate (as `FlashToast` is in
 * `(app)/layout.tsx`, after the `loading` check) — mounting it during SSR or
 * a pre-hydration render would read (and discard) a real flash before the
 * client is ready to show it, or mismatch server/client output.
 */
export function useFlashMessage(): FlashMessage | null {
  const pathname = usePathname();
  const [state, setState] = useState<FlashReadState>(() => ({ pathname, flash: takeFlash() }));

  if (state.pathname !== pathname) {
    setState({ pathname, flash: takeFlash() });
  }

  return state.flash;
}
