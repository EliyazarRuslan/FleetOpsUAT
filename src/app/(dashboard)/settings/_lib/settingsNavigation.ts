'use client';

import { createContext, useContext, useEffect, useId } from 'react';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';

/**
 * Settings sections switch in place (no route change), so the shared
 * useUnsavedGuard — which only sees link clicks to other paths and page
 * unloads — cannot catch a section switch. Sections holding staged edits
 * register here; the Settings page asks before switching away.
 */
const dirtySections = new Set<string>();

export function hasUnsavedSettingsChanges(): boolean {
  return dirtySections.size > 0;
}

/** Warn before staged edits are lost: page unload, other routes, and section switches. */
export function useSettingsUnsavedGuard(isDirty: boolean): void {
  const id = useId();
  useUnsavedGuard(isDirty);
  useEffect(() => {
    if (!isDirty) return undefined;
    dirtySections.add(id);
    return () => {
      dirtySections.delete(id);
    };
  }, [isDirty, id]);
}

/** Switch the Settings pane from inside a section (e.g. Data Sync → Scheduled Jobs). */
export const SettingsNavContext = createContext<(sectionId: string) => void>(() => {});

export function useGoToSettingsSection(): (sectionId: string) => void {
  return useContext(SettingsNavContext);
}
