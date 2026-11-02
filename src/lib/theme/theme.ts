import { z } from 'zod';
import { DEFAULT_PALETTE, PALETTE_IDS } from './palettes';

/** fc_user_preferences.pref_key for the user's theme. */
export const THEME_PREF_KEY = 'ui:theme';

/** `system` follows the OS `prefers-color-scheme`; it resolves client-side. */
export const THEME_MODES = ['light', 'dark', 'system'] as const;

export const themeSchema = z
  .object({
    palette: z.enum(PALETTE_IDS),
    mode: z.enum(THEME_MODES),
  })
  .strict();

export type ThemePref = z.infer<typeof themeSchema>;
export type ThemeMode = ThemePref['mode'];
/** What actually paints: `system` resolved against the OS preference. */
export type ResolvedMode = Exclude<ThemeMode, 'system'>;

export const DEFAULT_THEME: ThemePref = { palette: DEFAULT_PALETTE, mode: 'light' };

export function parseTheme(raw: unknown): ThemePref {
  const result = themeSchema.safeParse(raw);
  return result.success ? result.data : DEFAULT_THEME;
}

/** Parse the JSON string stored in fc_user_preferences.value. */
export function parseStoredTheme(json: string | null | undefined): ThemePref {
  if (!json) return DEFAULT_THEME;
  try {
    return parseTheme(JSON.parse(json));
  } catch {
    return DEFAULT_THEME;
  }
}
