import { z } from 'zod';
import { DEFAULT_THEME_ID, THEMES, themeChrome, type ThemeId } from './recipes';
import { themeSchema, type ResolvedMode, type ThemeMode, type ThemePref } from './theme';

export function isTouchFirstDevice(): boolean {
  return Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
    (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
}

export function effectiveTheme(pref: ThemePref, touchFirst: boolean): ThemeId {
  return touchFirst && THEMES.some(({ id, desktopOnly }) => id === pref.theme && desktopOnly)
    ? DEFAULT_THEME_ID : pref.theme;
}

// A later look invalidates a queued transition. Only a later mode change
// restarts the two-frame freeze, so a same-mode pick cannot strand it.
let lookVersion = 0;
let modeVersion = 0;

/** Apply the whole look on <html> so body-level portals inherit it too. */
export function applyLook(
  { theme, mode }: { theme: ThemeId; mode: ResolvedMode },
  { animate = true, modeOnly = false }: { animate?: boolean; modeOnly?: boolean } = {},
): void {
  const { dataset } = document.documentElement;
  const version = ++lookVersion;
  const swap = () => {
    if (version !== lookVersion) return;
    if (modeOnly || theme === DEFAULT_THEME_ID) delete dataset.theme;
    else dataset.theme = theme;
    if (mode === 'dark') dataset.mode = mode;
    else delete dataset.mode;
    if (modeOnly) delete dataset.chrome;
    else dataset.chrome = themeChrome(theme, mode);
  };

  if ((dataset.mode ?? 'light') !== mode) {
    const freeze = ++modeVersion;
    dataset.themeSwapping = '';
    swap();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (freeze === modeVersion) delete dataset.themeSwapping;
    }));
  } else if (!modeOnly && animate && (dataset.theme ?? DEFAULT_THEME_ID) !== theme &&
    typeof document.startViewTransition === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    // A newer pick or hidden tab can skip the animation while still applying the swap.
    document.startViewTransition(swap)?.ready?.catch(() => {});
  } else {
    swap();
  }
}

export function clearLook(): void {
  ++lookVersion;
  ++modeVersion;
  const { dataset } = document.documentElement;
  delete dataset.theme;
  delete dataset.mode;
  delete dataset.chrome;
  delete dataset.themeSwapping;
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

export const THEME_CACHE_KEY = 'fleetops:theme';
export const MODE_CACHE_KEY = 'fleetops:theme-mode';

// Ownership is local metadata. Never include it in the server preference.
const cachedThemeSchema = themeSchema.extend({ userId: z.number().int().positive().optional() });

export function cacheTheme(pref: ThemePref, userId: number): void {
  try {
    // Compare the full key only so a legacy mode hint is still migrated on mount.
    const cached = parseCachedTheme(window.localStorage.getItem(THEME_CACHE_KEY), userId);
    if (cached?.theme === pref.theme && cached.mode === pref.mode && cached.festive === pref.festive) return;
    window.localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ ...pref, userId }));
    window.localStorage.removeItem(MODE_CACHE_KEY);
  } catch (err) {
    console.error('[theme] could not cache theme:', err);
  }
}

// Before auth we can paint any valid cache, including legacy entries. Once
// signed in, only a matching owner can supply a save or rollback baseline.
export function parseCachedTheme(raw: string | null, userId?: number): ThemePref | null {
  if (!raw) return null;
  try {
    const result = cachedThemeSchema.safeParse(JSON.parse(raw));
    if (!result.success) return null;
    const { userId: owner, ...pref } = result.data;
    return userId === undefined || owner === userId ? pref : null;
  } catch {
    return null;
  }
}

export function clearThemeCache(): void {
  try {
    window.localStorage.removeItem(THEME_CACHE_KEY);
    window.localStorage.removeItem(MODE_CACHE_KEY);
  } catch (err) {
    console.error('[theme] could not clear cached theme:', err);
  }
}

export function readCachedTheme(userId?: number): ThemePref | null {
  try {
    const raw = window.localStorage.getItem(THEME_CACHE_KEY);
    if (raw !== null || userId !== undefined) return parseCachedTheme(raw, userId);
    const mode = window.localStorage.getItem(MODE_CACHE_KEY);
    return mode === 'dark' || mode === 'light' ? { theme: DEFAULT_THEME_ID, mode } : null;
  } catch {
    return null;
  }
}
