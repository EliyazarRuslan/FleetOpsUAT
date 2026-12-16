import { expect, it } from 'vitest';
import { parseStoredTheme, parseTheme, themeSchema } from './theme';

it.each([
  ['paper-gold', 'charcoal'], ['graphite', 'charcoal'], ['midnight-navy', 'charcoal'],
  ['copper-sand', 'materialist'], ['sunset-amber', 'materialist'],
  ['teal-slate', 'mineral'], ['clear-sky', 'mineral'], ['royal-indigo', 'plum'],
  ['ruby-wine', 'pink'], ['rose-gold', 'pink'], ['sage-olive', 'vault'], ['deep-forest', 'vault'],
])('saved palette %s opens on %s', (palette, theme) => {
  expect(parseTheme({ palette, mode: 'dark' })).toEqual({ theme, mode: 'dark' });
});
it('reads the new shape', () => {
  expect(parseTheme({ theme: 'vault', mode: 'system', festive: 'on' })).toEqual({ theme: 'vault', mode: 'system', festive: 'on' });
});
it.each([
  null, undefined, 'vault', 42, [], {},
  { theme: 'nope', mode: 'light' }, { theme: 'vault' }, { theme: 'vault', mode: 'dim' },
  { palette: '__proto__', mode: 'dark' }, { palette: 'constructor', mode: 'dark' },
  { palette: 'ruby-wine', mode: 'dark', festive: 'off' }, { theme: 'vault', mode: 'light', festive: 'maybe' },
  { palette: 'nope', mode: 'light' }, { theme: 'vault', mode: 'light', extra: 1 },
  { palette: 'teal-slate', mode: 'light', theme: 'vault' },
])('falls back to the default look for %j', (raw) => {
  expect(parseTheme(raw)).toEqual({ theme: 'charcoal', mode: 'light' });
});
it('parseStoredTheme survives broken JSON', () => {
  expect(parseStoredTheme('{"theme":')).toEqual({ theme: 'charcoal', mode: 'light' });
});

it('reads stored JSON without changing the requested mode', () => {
  expect(parseStoredTheme('{"palette":"ruby-wine","mode":"system"}')).toEqual({ theme: 'pink', mode: 'system' });
  expect(parseStoredTheme(null)).toEqual({ theme: 'charcoal', mode: 'light' });
});
it('only accepts current preferences for writes', () => {
  expect(themeSchema.safeParse({ palette: 'graphite', mode: 'light' }).success).toBe(false);
  expect(themeSchema.safeParse({ theme: 'flint', mode: 'light', festive: 'off' }).success).toBe(true);
});

it('falls back when a property cannot be read', () => {
  const raw = { get theme() { throw new Error('unreadable'); }, mode: 'dark' };
  expect(parseTheme(raw)).toEqual({ theme: 'charcoal', mode: 'light' });
});
