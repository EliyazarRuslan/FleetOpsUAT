/**
 * "Hide days with no activity" — a per-viewer preference for the time
 * record, ON by default. Kept in localStorage, which can be missing or throw
 * (private mode, blocked site data), so every access is guarded and the
 * preference falls back to the default. Read with useSyncExternalStore.
 */

export const HIDE_IDLE_DAYS_KEY = 'fleetops.incentives.hide-idle-days';

const listeners = new Set<() => void>();
/** This tab's choice — wins over storage so the toggle works even when storage is blocked. */
let sessionChoice: boolean | null = null;

/** Stored '0' means the viewer turned it off; anything else keeps the default (on). */
export function parseHideIdle(raw: string | null): boolean {
  return raw !== '0';
}

export function getHideIdleSnapshot(): boolean {
  if (sessionChoice != null) return sessionChoice;
  try {
    return parseHideIdle(window.localStorage.getItem(HIDE_IDLE_DAYS_KEY));
  } catch {
    return true;
  }
}

export function getHideIdleServerSnapshot(): boolean {
  return true;
}

export function subscribeHideIdle(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setHideIdle(hide: boolean): void {
  sessionChoice = hide;
  try {
    window.localStorage.setItem(HIDE_IDLE_DAYS_KEY, hide ? '1' : '0');
  } catch (e) {
    console.error('[incentives] could not save the hide-idle-days preference', e);
  }
  listeners.forEach((l) => l());
}
