'use client';

import { useLayoutEffect } from 'react';
import { DEFAULT_THEME_ID } from '@/lib/theme/recipes';
import { applyLook, clearLook, readCachedMode } from '@/lib/theme/dom';

/**
 * Dashboard-layout hook: paint the user's last dark mode while the
 * /api/auth/me probe is still loading (the ThemeProvider mounts only after
 * it), so a hard reload doesn't flash light. Cleared when the dashboard
 * unmounts so login, /m and public routes stay light.
 */
export function useCachedThemeMode(): void {
  useLayoutEffect(() => {
    if (readCachedMode() === 'dark') applyLook({ theme: DEFAULT_THEME_ID, mode: 'dark' });
    return clearLook;
  }, []);
}
