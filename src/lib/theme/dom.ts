import { DEFAULT_THEME_ID, themeChrome, type ThemeId } from './recipes';
import type { ResolvedMode, ThemeMode } from './theme';

/** Apply the whole look on <html> so body-level portals inherit it too. */
export function applyLook({ theme, mode }: { theme: ThemeId; mode: ResolvedMode }): void {
  const { dataset } = document.documentElement;
  if (theme === DEFAULT_THEME_ID) delete dataset.theme;
  else dataset.theme = theme;
  if (mode === 'dark') dataset.mode = mode;
  else delete dataset.mode;
  dataset.chrome = themeChrome(theme, mode);
}

export function clearLook(): void {
  const { dataset } = document.documentElement;
  delete dataset.theme;
  delete dataset.mode;
  delete dataset.chrome;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

export function resolveMode(mode: ThemeMode, systemDark: boolean): ResolvedMode {
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  return mode;
}

export function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Subscribe to OS dark-mode changes. Returns the unsubscribe function. */
export function watchSystemMode(onChange: (dark: boolean) => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(DARK_QUERY);
  const listener = (event: { matches: boolean }) => onChange(event.matches);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/**
 * Last resolved mode, cached so a hard reload can paint dark before
 * /api/auth/me returns. Only a hint: ThemeProvider stays the source of truth.
 */
export const MODE_CACHE_KEY = 'fleetops:theme-mode';

export function cacheResolvedMode(mode: ResolvedMode): void {
  try {
    window.localStorage.setItem(MODE_CACHE_KEY, mode);
  } catch (err) {
    // Private mode / blocked storage: the flash-avoidance hint is optional.
    console.error('[theme] could not cache mode:', err);
  }
}

export function readCachedMode(): ResolvedMode | null {
  try {
    const value = window.localStorage.getItem(MODE_CACHE_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}
