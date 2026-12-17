'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from '@/components/ui/Toast';
import {
  applyLook, cacheTheme, clearLook, effectiveTheme, isTouchFirstDevice, parseCachedTheme, readCachedTheme,
  resolveMode, systemPrefersDark, THEME_CACHE_KEY, watchSystemMode,
} from '@/lib/theme/dom';
import { DEFAULT_THEME, THEME_PREF_KEY, type ResolvedMode, type ThemeMode, type ThemePref } from '@/lib/theme/theme';
import type { ThemeId } from '@/lib/theme/recipes';
import { ThemeContext, type ThemeChoiceOptions } from './useTheme';

const noopUnsubscribe = () => {};
const serverPrefersDark = () => false;
const SETTLED: Promise<void> = Promise.resolve();

function sameTheme(a: ThemePref, b: ThemePref) {
  return a.theme === b.theme && a.mode === b.mode && a.festive === b.festive;
}

function paint(pref: ThemePref, mode: ResolvedMode, modeOnly: boolean, animate = false) {
  applyLook({ theme: effectiveTheme(pref, isTouchFirstDevice()), mode }, { animate, modeOnly });
}

/** The auth response takes over from the pre-paint cache before the shell paints. */
export function ThemeProvider({ userId, initial, modeOnly = false, children }: {
  userId: number;
  initial: ThemePref | null;
  modeOnly?: boolean;
  children: ReactNode;
}) {
  const [baseline] = useState(() => initial ?? readCachedTheme(userId));
  const [theme, setTheme] = useState(baseline ?? DEFAULT_THEME);
  const initialRef = useRef(initial);
  const themeRef = useRef(theme);
  const savedRef = useRef({ pref: theme, seq: 0, trusted: baseline !== null });
  const saveSeq = useRef(0);
  const startedSeq = useRef(0);
  const saveChain = useRef(SETTLED);
  const pickerOpen = useRef(false);
  // A picker choice stays pending without a timer until close or pagehide.
  const deferredSave = useRef<ReturnType<typeof setTimeout> | 'picker' | null>(null);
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
    paint(theme, printing.current ? 'light' : resolvedMode, modeOnly, animateNext.current);
    animateNext.current = false;
  }, [theme, resolvedMode, modeOnly]);

  useLayoutEffect(() => {
    // An unavailable preference is not a server decision to reset other tabs.
    if (initialRef.current) cacheTheme(initialRef.current, userId);
    return clearLook;
  }, [userId]);

  const save = useCallback((next: ThemePref, seq: number, pageHiding = false) => {
    // A round trip to the last saved/adopted choice needs no queue or pagehide PUT.
    const previous = saveChain.current;
    if (previous === SETTLED && sameTheme(next, savedRef.current.pref)) return SETTLED;
    const send = async () => {
      // Pagehide may have already sent this pick or a newer one.
      if (seq <= startedSeq.current) return;
      startedSeq.current = seq;
      // Compare after earlier saves settle. During pagehide an in-flight PUT
      // may still replace the baseline, so send the final choice in that case.
      if (!pageHiding && sameTheme(next, savedRef.current.pref)) return;
      try {
        const res = await fetch('/api/user-preferences', {
          method: 'PUT',
          keepalive: true,
          signal: AbortSignal.timeout(10_000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: THEME_PREF_KEY, value: next }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // Only a newer successful save supersedes this rollback target.
        if (seq > savedRef.current.seq) savedRef.current = { pref: next, seq, trusted: true };
        if (seq === saveSeq.current) cacheTheme(next, userId);
      } catch (err) {
        console.error('[theme] save failed:', err);
        if (seq !== saveSeq.current) return;
        // A previous optimistic pick may itself have failed.
        themeRef.current = savedRef.current.pref;
        animateNext.current = false;
        if (savedRef.current.trusted) cacheTheme(savedRef.current.pref, userId);
        setTheme(savedRef.current.pref);
        toast("Couldn't save theme. Try again.", 'error');
      }
    };

    // Normal saves serialize. Pagehide has to start fetch in this event turn.
    // Join both requests for a restored tab. The server has no ordering guard
    // for an older PUT already in flight when the page goes away.
    const request = pageHiding ? Promise.all([previous, send()]).then(() => undefined) : previous.then(send);
    const pending = request.finally(() => {
      if (saveChain.current === pending) saveChain.current = SETTLED;
    });
    saveChain.current = pending;
    return pending;
  }, [userId]);

  const cancelDeferred = useCallback(() => {
    if (deferredSave.current !== null && deferredSave.current !== 'picker') clearTimeout(deferredSave.current);
    deferredSave.current = null;
  }, []);

  const setPickerOpen = useCallback((open: boolean) => {
    pickerOpen.current = open;
    if (open && deferredSave.current !== null) {
      cancelDeferred();
      deferredSave.current = 'picker';
    }
  }, [cancelDeferred]);

  const flush = useCallback(() => {
    if (deferredSave.current === null) return saveChain.current;
    cancelDeferred();
    return save(themeRef.current, saveSeq.current);
  }, [cancelDeferred, save]);

  const commit = useCallback((patch: Partial<ThemePref>, { animate = true, defer = false }: ThemeChoiceOptions = {}) => {
    const previous = themeRef.current;
    const next = { ...previous, ...patch };
    if (sameTheme(next, previous)) return defer ? SETTLED : flush();

    // Update the ref synchronously so rapid look and mode picks compose.
    cancelDeferred();
    const seq = ++saveSeq.current;
    themeRef.current = next;
    animateNext.current = animate;
    // Without a known baseline, wait for a successful PUT before publishing
    // anything. A failed pick must leave other sessions and tabs untouched.
    if (savedRef.current.trusted) cacheTheme(next, userId);
    setTheme(next);
    if (!defer) return save(next, seq);
    deferredSave.current = pickerOpen.current ? 'picker' : setTimeout(flush, 400);
    return SETTLED;
  }, [cancelDeferred, flush, save, userId]);

  useEffect(() => {
    const hasPendingPick = () => deferredSave.current !== null || saveChain.current !== SETTLED;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_CACHE_KEY || hasPendingPick()) return;
      const next = parseCachedTheme(event.newValue, userId);
      if (!next) return;
      // If the other tab rolls back, its new storage event updates this baseline too.
      savedRef.current = { pref: next, seq: saveSeq.current, trusted: true };
      themeRef.current = next;
      animateNext.current = false;
      setTheme(next);
    };
    const onPageHide = () => {
      if (!hasPendingPick() || saveSeq.current <= startedSeq.current) return;
      cancelDeferred();
      void save(themeRef.current, saveSeq.current, true);
    };
    const beforePrint = () => {
      printing.current = true;
      paint(themeRef.current, 'light', modeOnly);
    };
    const afterPrint = () => {
      printing.current = false;
      const pref = themeRef.current;
      paint(pref, resolveMode(pref.mode, systemPrefersDark()), modeOnly);
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
      window.removeEventListener('pagehide', onPageHide);
      void flush();
      // A late rejection must not roll back the next session's cache or toast there.
      saveSeq.current += 1;
    };
  }, [cancelDeferred, flush, modeOnly, save, userId]);

  const chooseTheme = useCallback((id: ThemeId, options?: ThemeChoiceOptions) => commit({ theme: id }, options), [commit]);
  const chooseMode = useCallback((mode: ThemeMode, options?: ThemeChoiceOptions) => commit({ mode }, options), [commit]);

  const value = useMemo(() => ({ theme, resolvedMode, chooseTheme, chooseMode, setPickerOpen, flush }),
    [theme, resolvedMode, chooseTheme, chooseMode, setPickerOpen, flush]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
