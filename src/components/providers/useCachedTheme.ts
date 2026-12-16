'use client';

import { useLayoutEffect } from 'react';
import { DEFAULT_THEME } from '@/lib/theme/theme';
import { applyLook, clearLook, effectiveTheme, isTouchFirstDevice, readCachedTheme, resolveMode, systemPrefersDark } from '@/lib/theme/dom';

/** Bridge client navigation and the auth probe until ThemeProvider mounts. */
export function useCachedTheme({ modeOnly = false }: { modeOnly?: boolean } = {}): void {
  useLayoutEffect(() => {
    const pref = readCachedTheme() ?? DEFAULT_THEME;
    const mode = resolveMode(pref.mode, systemPrefersDark());
    // The guide historically uses only a dark-mode hint while loading.
    if (!modeOnly || mode === 'dark') {
      const theme = modeOnly ? DEFAULT_THEME.theme : effectiveTheme(pref, isTouchFirstDevice());
      applyLook({ theme, mode }, { animate: false });
    }
    return clearLook;
  }, [modeOnly]);
}
