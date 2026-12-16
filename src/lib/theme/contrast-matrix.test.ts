import { describe, expect, it } from 'vitest';
import { contrast, parseHex } from './color';
import { contrastPairs } from './pairs';
import { resolvedLooks } from './pinned';
import { THEME_IDS } from './recipes';
import { DS_TOKENS, type DsToken } from './tokens';

describe('contrast matrix: every look, both modes, no exemptions', () => {
  const looks = resolvedLooks();
  it('covers every look in both modes', () => {
    expect(looks.map((l) => `${l.id}/${l.mode}`).sort()).toEqual(THEME_IDS.flatMap((id) => [`${id}/dark`, `${id}/light`]).sort());
  });
  for (const look of looks) {
    it(`${look.id}/${look.mode} defines every token`, () => {
      expect(Object.keys(look.tokens).sort()).toEqual([...DS_TOKENS].sort());
    });
    const pairs = contrastPairs(look.tokens, look.mode);
    it(`${look.id}/${look.mode} covers every distinct pair`, () => {
      expect(pairs).toContainEqual({
        label: '--ds-chrome-mark on --ds-chrome-bg', min: 4.5,
        fg: look.tokens['--ds-chrome-mark'], bg: look.tokens['--ds-chrome-bg'],
      });
      expect(new Set(pairs.map(({ label }) => label)).size).toBe(look.mode === 'light' ? 104 : 100);
    });
    for (const pair of pairs) {
      it(`${look.id}/${look.mode}: ${pair.label} ≥ ${pair.min}:1`, () => {
        expect(contrast(parseHex(pair.fg), parseHex(pair.bg))).toBeGreaterThanOrEqual(pair.min);
      });
    }
    it(`${look.id}/${look.mode}: disabled text is quieter than caption text`, () => {
      const on = (token: DsToken) => contrast(parseHex(look.tokens[token]), parseHex(look.tokens['--ds-surface']));
      expect(on('--ds-text-disabled')).toBeLessThan(on('--ds-text-tertiary'));
    });
  }
});
