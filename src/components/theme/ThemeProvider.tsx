'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Theme = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  /** The user's stored preference. `system` means "track OS-level setting". */
  theme: Theme;
  /** The effective theme actually rendered right now — never `system`. */
  resolvedTheme: 'light' | 'dark';
  /** Persist a new preference. Passing `system` clears any explicit choice. */
  setTheme: (next: Theme) => void;
  /** Cycle light → dark → system → light. Used by the header toggle. */
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = 'fleetops:theme';

function readSystemPreference(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'system';
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

function applyToDocument(resolved: 'light' | 'dark') {
  if (typeof document === 'undefined') return;
  // Always set the attribute (even for light) so the toggle reflects an
  // explicit state — avoids "no attribute means system" ambiguity post-hydration.
  document.documentElement.setAttribute('data-theme', resolved);
}

/**
 * Pre-paint script that runs before React hydrates. Decides the resolved
 * theme from localStorage + system preference and writes the attribute on
 * <html> synchronously to prevent a white→dark flash. Injected by the
 * root layout via a `<script>` tag.
 */
export const themePreloadScript = `
(function () {
  try {
    var stored = localStorage.getItem('${STORAGE_KEY}');
    var mode = stored === 'light' || stored === 'dark' ? stored
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', mode);
  } catch (e) { /* localStorage unavailable — fall through to default light */ }
})();
`;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('system');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');

  // Hydrate from storage on mount.
  useEffect(() => {
    const stored = readStoredTheme();
    const resolved = stored === 'system' ? readSystemPreference() : stored;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage; cannot read during render (SSR-safe)
    setThemeState(stored);
    setResolvedTheme(resolved);
    applyToDocument(resolved);
  }, []);

  // Watch OS-level preference when the user picks `system`.
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => {
      const next = e.matches ? 'dark' : 'light';
      setResolvedTheme(next);
      applyToDocument(next);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    if (next === 'system') {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, next);
    }
    const resolved = next === 'system' ? readSystemPreference() : next;
    setResolvedTheme(resolved);
    applyToDocument(resolved);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme, toggleTheme }),
    [theme, resolvedTheme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }
  return ctx;
}
