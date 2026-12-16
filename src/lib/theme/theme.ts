import { z } from 'zod';
import { DEFAULT_THEME_ID, THEME_IDS, type ThemeId } from './recipes';

/** fc_user_preferences.pref_key for the user's theme. */
export const THEME_PREF_KEY = 'ui:theme';

/** `system` follows the OS `prefers-color-scheme`; it resolves client-side. */
export const THEME_MODES = ['light', 'dark', 'system'] as const;

export const themeSchema = z.strictObject({
  theme: z.enum(THEME_IDS),
  mode: z.enum(THEME_MODES),
  festive: z.enum(['off', 'on']).optional(),
});

export type ThemePref = z.infer<typeof themeSchema>;
export type ThemeMode = ThemePref['mode'];
/** What actually paints: `system` resolved against the OS preference. */
export type ResolvedMode = Exclude<ThemeMode, 'system'>;

export const DEFAULT_THEME: ThemePref = { theme: DEFAULT_THEME_ID, mode: 'light' };

export const PALETTE_TO_THEME: Readonly<Record<string, ThemeId>> = {
  'paper-gold': 'charcoal',
  graphite: 'charcoal',
  'midnight-navy': 'charcoal',
  'copper-sand': 'materialist',
  'sunset-amber': 'materialist',
  'teal-slate': 'mineral',
  'clear-sky': 'mineral',
  'royal-indigo': 'plum',
  'ruby-wine': 'pink',
  'rose-gold': 'pink',
  'sage-olive': 'vault',
  'deep-forest': 'vault',
};

const legacySchema = z.strictObject({
  palette: z.enum(Object.keys(PALETTE_TO_THEME)),
  mode: z.enum(THEME_MODES),
});

/** Migrate on read only. A subsequent user choice saves the new shape. */
export function parseTheme(raw: unknown): ThemePref {
  try {
    const result = themeSchema.safeParse(raw);
    if (result.success) return result.data;
    const legacy = legacySchema.safeParse(raw);
    if (!legacy.success) return DEFAULT_THEME;
    return { theme: PALETTE_TO_THEME[legacy.data.palette], mode: legacy.data.mode };
  } catch {
    // Unknown input can include throwing getters, even with safeParse.
    return DEFAULT_THEME;
  }
}

/** Parse the JSON string stored in fc_user_preferences.value. */
export function parseStoredTheme(raw: string | null): ThemePref {
  if (!raw) return DEFAULT_THEME;
  try {
    return parseTheme(JSON.parse(raw));
  } catch {
    return DEFAULT_THEME;
  }
}
