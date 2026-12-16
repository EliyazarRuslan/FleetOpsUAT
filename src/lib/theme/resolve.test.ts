import { expect, it } from 'vitest';
import { contrast, parseHex } from './color';
import { CHARCOAL_DARK, CHARCOAL_LIGHT } from './pinned';
import { DEFAULT_THEME_ID, isThemeId, THEME_IDS, THEME_RECIPES, THEMES, type ThemeId } from './recipes';
import { resolveTheme } from './resolve';

const byId = (id: ThemeId) => THEME_RECIPES.find((recipe) => recipe.id === id)!;

it('lists the seven looks in order, with charcoal first and still the default', () => {
  expect(DEFAULT_THEME_ID).toBe('charcoal');
  expect(THEMES.map(({ id }) => id)).toEqual(THEME_IDS);
  expect(THEME_IDS.every(isThemeId)).toBe(true);
  for (const value of ['dark', 'pixel', 'constructor', null, ['pink']]) expect(isThemeId(value)).toBe(false);
});

it('six recipes, CRM values', () => {
  expect(THEME_RECIPES.map((r) => r.id)).toEqual(['materialist', 'vault', 'pink', 'flint', 'mineral', 'plum']);
  expect(byId('flint')).toMatchObject({ accent: [60, 66, 73], chrome: 'desk', chromeDivider: true, radius: { control: 3, card: 4 }, rowHeight: 40, elevation: 'flat' });
  expect(byId('pink').radius).toEqual({ control: 8, card: 14 });
  expect(byId('vault').chrome).toEqual({ l: 0.27, c: 0.045, h: 165 });
});
it('chrome kind', () => {
  expect(resolveTheme(byId('vault'), 'light').chrome).toBe('dark');
  expect(resolveTheme(byId('mineral'), 'light').chrome).toBe('light');
  for (const r of THEME_RECIPES) expect(resolveTheme(r, 'dark').chrome).toBe('dark');
});
it('flint light keeps a hairline between desk and page', () => {
  const t = resolveTheme(byId('flint'), 'light').tokens;
  expect(t['--ds-chrome-border']).toBe(t['--ds-border']);
});
it('resolving is pure', () => {
  expect(resolveTheme(byId('plum'), 'dark')).toEqual(resolveTheme(byId('plum'), 'dark'));
});
it("pinned charcoal keeps today's values", () => {
  expect(CHARCOAL_LIGHT['--ds-header-bg']).toBe('#FFFFFF');
  expect(CHARCOAL_LIGHT['--ds-chrome-bg']).toBe('#1C1C1E');
  expect(CHARCOAL_DARK['--ds-bg-page']).toBe('#111214');
  expect(CHARCOAL_DARK['--ds-surface']).toBe('#1A1B1E');
  expect(CHARCOAL_DARK['--ds-text-primary']).toBe('#ECEAE6');
});

it('keeps charcoal border neutrals fixed in both modes and carries the dark overrides', () => {
  for (const tokens of [CHARCOAL_LIGHT, CHARCOAL_DARK]) {
    expect(tokens['--ds-slate-300']).toBe('#CBD5E1');
    expect(tokens['--ds-slate-400']).toBe('#94A3B8');
    expect(tokens['--ds-accent-on-dark']).toBe('#F5A623');
  }
  expect(CHARCOAL_DARK).toMatchObject({
    '--ds-status-muted-bg': '#1E1F23',
    '--ds-status-muted-text': '#A1A8B3',
    '--ds-overlay-ring': '#3A3D44',
    '--ds-header-bg': '#1A1B1E',
  });
});

it('maps the header to chrome or paper in both modes', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const recipe of THEME_RECIPES) {
      expect(recipe.header).toBe('chrome');
      const { tokens } = resolveTheme(recipe, mode);
      for (const key of ['bg', 'text', 'text-secondary', 'border', 'hover', 'focus'] as const) {
        expect(tokens[`--ds-header-${key}`]).toBe(tokens[`--ds-chrome-${key}`]);
      }
      expect(tokens['--ds-surface-disabled']).toBe(tokens['--ds-surface-hover']);
    }
    const { tokens } = resolveTheme({ ...byId('vault'), header: 'paper' }, mode);
    expect(tokens).toMatchObject({
      '--ds-header-bg': tokens['--ds-surface'],
      '--ds-header-text': tokens['--ds-text-primary'],
      '--ds-header-text-secondary': tokens['--ds-text-secondary'],
      '--ds-header-border': tokens['--ds-border'],
      '--ds-header-hover': tokens['--ds-surface-subtle'],
      '--ds-header-focus': tokens['--ds-focus'],
    });
  }
});

it('solves strong accents and the upper slate ramp to the recipe targets', () => {
  for (const recipe of THEME_RECIPES) {
    for (const mode of ['light', 'dark'] as const) {
      const { tokens } = resolveTheme(recipe, mode);
      const bases = ['--ds-bg-page', '--ds-surface', '--ds-surface-subtle'] as const;
      for (const bg of bases) {
        expect(contrast(parseHex(tokens['--ds-accent-strong']), parseHex(tokens[bg]))).toBeGreaterThanOrEqual(9);
      }
      for (const bg of [...bases, '--ds-surface-hover', '--ds-surface-overlay'] as const) {
        for (const fg of ['--ds-slate-800', '--ds-slate-900'] as const) {
          expect(contrast(parseHex(tokens[fg]), parseHex(tokens[bg]))).toBeGreaterThanOrEqual(7);
        }
      }
      expect(contrast(parseHex(tokens['--ds-accent-on-dark']), parseHex('#1C1C1E'))).toBeGreaterThanOrEqual(7);
    }
  }
});
