/* Theme context + consumer hook — separate from ThemeProvider.tsx so the
 * provider file exports only a component (React Fast Refresh boundary). */

import { createContext, use } from 'react';
import { DEFAULT_THEME, type ResolvedMode, type ThemeMode, type ThemePref } from '@/lib/theme/theme';
import type { ThemeId } from '@/lib/theme/recipes';

export interface ThemeChoiceOptions {
  animate?: boolean;
  defer?: boolean;
}

export interface ThemeContextValue {
  theme: ThemePref;
  resolvedMode: ResolvedMode;
  chooseTheme: (id: ThemeId, options?: ThemeChoiceOptions) => Promise<void>;
  chooseMode: (mode: ThemeMode, options?: ThemeChoiceOptions) => Promise<void>;
  setPickerOpen: (open: boolean) => void;
  flush: () => Promise<void>;
}

export const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  resolvedMode: 'light',
  chooseTheme: async () => {},
  chooseMode: async () => {},
  setPickerOpen: () => {},
  flush: async () => {},
});

export function useTheme(): ThemeContextValue {
  return use(ThemeContext);
}
