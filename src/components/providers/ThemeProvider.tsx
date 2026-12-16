'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from '@/components/ui/Toast';
import { applyLook, cacheResolvedMode, clearLook, resolveMode, systemPrefersDark, watchSystemMode } from '@/lib/theme/dom';
import { THEME_PREF_KEY, type ThemeMode, type ThemePref } from '@/lib/theme/theme';
import type { ThemeId } from '@/lib/theme/recipes';
import { ThemeContext } from './useTheme';

const noopUnsubscribe = () => {};
const serverPrefersDark = () => false;
/** Seed for the save chain; hoisted so the ref initialiser doesn't allocate a promise every render. */
const SETTLED: Promise<void> = Promise.resolve();

/**
 * Owns the signed-in user's theme. `initial` comes from /api/auth/me, which
 * the dashboard layout awaits before rendering — so the look and mode are
 * on <html> before the shell paints. Choosing a look or mode applies
 * instantly, then saves; a failed save reverts and toasts.
 */
export function ThemeProvider({ initial, children }: { initial: ThemePref; children: ReactNode }) {
  const [theme, setTheme] = useState<ThemePref>(initial);
  const themeRef = useRef(theme);
  // Last theme the server confirmed; a failed save reverts here, not to an
  // earlier pick that may itself never have been saved.
  const savedRef = useRef(initial);
  const saveSeq = useRef(0);
  const saveChain = useRef<Promise<void>>(SETTLED);

  // Only `system` listens to the OS; switching away unsubscribes.
  const following = theme.mode === 'system';
  const subscribe = useCallback(
    (onChange: () => void) => (following ? watchSystemMode(onChange) : noopUnsubscribe),
    [following],
  );
  const systemDark = useSyncExternalStore(subscribe, systemPrefersDark, serverPrefersDark);
  const resolvedMode = resolveMode(theme.mode, systemDark);

  // Layout effect (not useEffect) so look and mode are on <html> before the
  // first paint — otherwise light/gold flashes for one frame. Safe from SSR
  // warnings: this provider only renders client-side, after the dashboard
  // layout's /api/auth/me fetch resolves.
  useLayoutEffect(() => {
    themeRef.current = theme;
    applyLook({ theme: theme.theme, mode: resolvedMode });
  }, [theme, resolvedMode]);

  useLayoutEffect(() => {
    cacheResolvedMode(resolvedMode);
  }, [resolvedMode]);

  // Leaving the dashboard (login, /m, public routes) returns to the light default.
  useEffect(() => clearLook, []);

  /** Optimistically apply `patch`, then save it behind any earlier picks. */
  const commit = useCallback(async (patch: Partial<ThemePref>) => {
    const previous = themeRef.current;
    const next: ThemePref = { ...previous, ...patch };
    if (next.theme === previous.theme && next.mode === previous.mode) return;
    // Sync the ref now (not after re-render) so back-to-back picks chain.
    themeRef.current = next;
    const seq = ++saveSeq.current;
    setTheme(next);
    // Each PUT waits for the previous one so the server applies them in pick order.
    const save = async () => {
      try {
        const res = await fetch('/api/user-preferences', {
          method: 'PUT',
          // A hung request must not stall every later save in the chain.
          signal: AbortSignal.timeout(10_000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: THEME_PREF_KEY, value: next }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        savedRef.current = next;
      } catch (err) {
        console.error('[theme] save failed:', err);
        // A newer pick supersedes this one; its own outcome decides the UI.
        if (seq !== saveSeq.current) return;
        themeRef.current = savedRef.current;
        setTheme(savedRef.current);
        toast("Couldn't save theme. Try again.", 'error');
      }
    };
    saveChain.current = saveChain.current.then(save);
    await saveChain.current;
  }, []);

  const chooseTheme = useCallback((id: ThemeId) => commit({ theme: id }), [commit]);
  const chooseMode = useCallback((mode: ThemeMode) => commit({ mode }), [commit]);

  const value = useMemo(() => ({ theme, resolvedMode, chooseTheme, chooseMode }), [theme, resolvedMode, chooseTheme, chooseMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
