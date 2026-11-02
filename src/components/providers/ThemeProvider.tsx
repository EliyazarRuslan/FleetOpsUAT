'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from '@/components/ui/Toast';
import { applyPalette, clearPalette } from '@/lib/theme/dom';
import { THEME_PREF_KEY, type ThemePref } from '@/lib/theme/theme';
import type { PaletteId } from '@/lib/theme/palettes';
import { ThemeContext } from './useTheme';

/**
 * Owns the signed-in user's theme. `initial` comes from /api/auth/me, which
 * the dashboard layout awaits before rendering — so the palette is on <html>
 * before the shell paints. Choosing a palette applies instantly, then saves;
 * a failed save reverts and toasts.
 */
export function ThemeProvider({ initial, children }: { initial: ThemePref; children: ReactNode }) {
  const [theme, setTheme] = useState<ThemePref>(initial);
  const themeRef = useRef(theme);
  const saveSeq = useRef(0);
  const saveChain = useRef<Promise<void>>(Promise.resolve());

  // Layout effect (not useEffect) so the palette is on <html> before the first
  // paint — otherwise the gold default flashes for one frame. Safe from SSR
  // warnings: this provider only renders client-side, after the dashboard
  // layout's /api/auth/me fetch resolves.
  useLayoutEffect(() => {
    themeRef.current = theme;
    applyPalette(theme.palette);
  }, [theme]);

  useEffect(() => clearPalette, []);

  const choosePalette = useCallback(async (palette: PaletteId) => {
    const previous = themeRef.current;
    if (previous.palette === palette) return;
    const next: ThemePref = { ...previous, palette };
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
      } catch (err) {
        console.error('[theme] save failed:', err);
        // A newer pick supersedes this one; its own outcome decides the UI.
        if (seq !== saveSeq.current) return;
        themeRef.current = previous;
        setTheme(previous);
        toast("Couldn't save theme. Try again.", 'error');
      }
    };
    saveChain.current = saveChain.current.then(save);
    await saveChain.current;
  }, []);

  const value = useMemo(() => ({ theme, choosePalette }), [theme, choosePalette]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
