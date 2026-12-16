'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from '@/components/ui/Toast';
import {
  applyLook, cacheTheme, clearLook, effectiveTheme, isTouchFirstDevice, parseCachedTheme,
  resolveMode, systemPrefersDark, THEME_CACHE_KEY, watchSystemMode,
} from '@/lib/theme/dom';
import { THEME_PREF_KEY, type ResolvedMode, type ThemeMode, type ThemePref } from '@/lib/theme/theme';
import type { ThemeId } from '@/lib/theme/recipes';
import { ThemeContext, type ThemeChoiceOptions } from './useTheme';

const noopUnsubscribe = () => {};
const serverPrefersDark = () => false;
const SETTLED: Promise<void> = Promise.resolve();

function paint(pref: ThemePref, mode: ResolvedMode, animate = false) {
  applyLook({ theme: effectiveTheme(pref, isTouchFirstDevice()), mode }, { animate });
}

/** The auth response takes over from the pre-paint cache before the shell paints. */
export function ThemeProvider({ initial, children }: { initial: ThemePref; children: ReactNode }) {
  const [theme, setTheme] = useState<ThemePref>(initial);
  const themeRef = useRef(theme);
  const savedRef = useRef(initial);
  const saveSeq = useRef(0);
  const saveChain = useRef(SETTLED);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animateNext = useRef(false);
  const printing = useRef(false);

  // Only system mode listens to the OS. Its resolved value is never persisted.
  const following = theme.mode === 'system';
  const subscribe = useCallback(
    (onChange: () => void) => (following ? watchSystemMode(onChange) : noopUnsubscribe),
    [following],
  );
  const systemDark = useSyncExternalStore(subscribe, systemPrefersDark, serverPrefersDark);
  const resolvedMode = resolveMode(theme.mode, systemDark);

  useLayoutEffect(() => {
    paint(theme, printing.current ? 'light' : resolvedMode, animateNext.current);
    animateNext.current = false;
  }, [theme, resolvedMode]);

  useLayoutEffect(() => {
    cacheTheme(themeRef.current);
    return clearLook;
  }, []);

  // All PUTs share one queue, including a flush while an earlier PUT is in flight.
  const save = useCallback((next: ThemePref, seq: number) => {
    saveChain.current = saveChain.current.then(async () => {
      try {
        const res = await fetch('/api/user-preferences', {
          method: 'PUT',
          keepalive: true,
          signal: AbortSignal.timeout(10_000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: THEME_PREF_KEY, value: next }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        savedRef.current = next;
      } catch (err) {
        console.error('[theme] save failed:', err);
        if (seq !== saveSeq.current) return;
        // A previous optimistic pick may itself have failed.
        themeRef.current = savedRef.current;
        animateNext.current = false;
        cacheTheme(savedRef.current);
        setTheme(savedRef.current);
        toast("Couldn't save theme. Try again.", 'error');
      }
    });
    return saveChain.current;
  }, []);

  const cancelTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const flush = useCallback(() => {
    if (timer.current === null) return saveChain.current;
    cancelTimer();
    return save(themeRef.current, saveSeq.current);
  }, [cancelTimer, save]);

  const commit = useCallback((patch: Partial<ThemePref>, { animate = true, defer = false }: ThemeChoiceOptions = {}) => {
    const previous = themeRef.current;
    const next = { ...previous, ...patch };
    if (next.theme === previous.theme && next.mode === previous.mode) return defer ? SETTLED : flush();

    // Update the ref synchronously so rapid look and mode picks compose.
    cancelTimer();
    const seq = ++saveSeq.current;
    themeRef.current = next;
    animateNext.current = animate;
    cacheTheme(next);
    setTheme(next);
    if (!defer) return save(next, seq);
    timer.current = setTimeout(flush, 400);
    return SETTLED;
  }, [cancelTimer, flush, save]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_CACHE_KEY) return;
      const next = parseCachedTheme(event.newValue);
      if (!next) return;
      // An incoming choice supersedes unsent local picks. It may still be
      // optimistic in the other tab, so it isn't a server confirmation.
      cancelTimer();
      saveSeq.current += 1;
      themeRef.current = next;
      animateNext.current = false;
      setTheme(next);
    };
    const beforePrint = () => {
      printing.current = true;
      paint(themeRef.current, 'light');
    };
    const afterPrint = () => {
      printing.current = false;
      const pref = themeRef.current;
      paint(pref, resolveMode(pref.mode, systemPrefersDark()));
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
      window.removeEventListener('pagehide', flush);
      void flush();
      // A late rejection must not roll back the next session's cache or toast there.
      saveSeq.current += 1;
    };
  }, [cancelTimer, flush]);

  const chooseTheme = useCallback((id: ThemeId, options?: ThemeChoiceOptions) => commit({ theme: id }, options), [commit]);
  const chooseMode = useCallback((mode: ThemeMode, options?: ThemeChoiceOptions) => commit({ mode }, options), [commit]);

  const value = useMemo(() => ({ theme, resolvedMode, chooseTheme, chooseMode, flush }),
    [theme, resolvedMode, chooseTheme, chooseMode, flush]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
