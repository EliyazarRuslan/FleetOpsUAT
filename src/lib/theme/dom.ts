import { DEFAULT_PALETTE, type PaletteId } from './palettes';
import type { ResolvedMode, ThemeMode } from './theme';

/**
 * Palette lives on <html> so body-level portals (dialogs, toasts) inherit it.
 * The default palette is "no attribute" — the base @theme.
 */
export function applyPalette(id: PaletteId): void {
  const root = document.documentElement;
  if (id === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = id;
}

export function clearPalette(): void {
  delete document.documentElement.dataset.palette;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

export function resolveMode(mode: ThemeMode, systemDark: boolean): ResolvedMode {
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  return mode;
}

/** Light is "no attribute"; dark sets `<html data-mode="dark">` (src/app/dark.css). */
export function applyMode(mode: ResolvedMode): void {
  const root = document.documentElement;
  if (mode === 'dark') root.dataset.mode = 'dark';
  else delete root.dataset.mode;
}

export function clearMode(): void {
  delete document.documentElement.dataset.mode;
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
