import { describe, expect, it } from 'vitest';
import { PALETTES, DEFAULT_PALETTE } from './palettes';
import { DEFAULT_THEME, THEME_PREF_KEY, parseStoredTheme, parseTheme, themeSchema } from './theme';

describe('palette registry', () => {
  it('has 12 unique palettes with paper-gold first and default', () => {
    expect(PALETTES).toHaveLength(12);
    expect(new Set(PALETTES.map((p) => p.id)).size).toBe(12);
    expect(PALETTES[0].id).toBe('paper-gold');
    expect(DEFAULT_PALETTE).toBe('paper-gold');
  });
});

describe('theme schema', () => {
  it('uses the ui:theme preference key', () => {
    expect(THEME_PREF_KEY).toBe('ui:theme');
  });
  it('accepts a known palette in light mode', () => {
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode: 'light' }).success).toBe(true);
  });
  it.each(['dark', 'system'])('accepts %s mode', (mode) => {
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode }).success).toBe(true);
  });
  it('rejects unknown palettes, unknown modes and extra keys', () => {
    expect(themeSchema.safeParse({ palette: 'neon', mode: 'light' }).success).toBe(false);
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode: 'sepia' }).success).toBe(false);
    expect(themeSchema.safeParse({ palette: 'teal-slate' }).success).toBe(false);
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode: 'light', x: 1 }).success).toBe(false);
  });
  it('parseTheme falls back to the default on bad input', () => {
    expect(parseTheme({ palette: 'neon' })).toEqual(DEFAULT_THEME);
    expect(parseTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseTheme({ palette: 'ruby-wine', mode: 'light' })).toEqual({ palette: 'ruby-wine', mode: 'light' });
  });
  it('parseStoredTheme handles null, malformed JSON and valid JSON', () => {
    expect(parseStoredTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme('{not json')).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme('{"palette":"graphite","mode":"light"}')).toEqual({ palette: 'graphite', mode: 'light' });
  });
});
