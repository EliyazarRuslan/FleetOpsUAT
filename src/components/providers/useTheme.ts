/* Theme context + consumer hook — separate from ThemeProvider.tsx so the
 * provider file exports only a component (React Fast Refresh boundary). */

import { createContext, use } from 'react';
import { DEFAULT_THEME, type ThemePref } from '@/lib/theme/theme';
import type { PaletteId } from '@/lib/theme/palettes';

export interface ThemeContextValue {
  theme: ThemePref;
  choosePalette: (palette: PaletteId) => Promise<void>;
}

export const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  choosePalette: async () => {},
});

export function useTheme(): ThemeContextValue {
  return use(ThemeContext);
}
