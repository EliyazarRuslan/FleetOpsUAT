import { describe, expect, it } from 'vitest';
import { contrast, mix, oklch, parseHex } from './color';
import { contrastPairs } from './pairs';
import { resolvedLooks } from './pinned';
import { THEME_IDS } from './recipes';
import { DS_TOKENS, type DsToken } from './tokens';

// Preserve the CSS pins verbatim. Convert label inks and composite translucent
// table stripes and glass over a card only when measuring contrast.
function painted(value: string, surface: string) {
  const label = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  if (label) return oklch(Number(label[1]), Number(label[2]), Number(label[3]));
  const tint = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  if (tint) return mix([Number(tint[1]), Number(tint[2]), Number(tint[3])], parseHex(surface), Number(tint[4]));
  return parseHex(value);
}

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
      expect(new Set(pairs.map(({ label }) => label)).size).toBe(look.mode === 'light' ? 120 : 116);
    });
    for (const pair of pairs) {
      it(`${look.id}/${look.mode}: ${pair.label} ≥ ${pair.min}:1`, () => {
        const surface = look.tokens['--ds-surface'];
        expect(contrast(painted(pair.fg, surface), painted(pair.bg, surface))).toBeGreaterThanOrEqual(pair.min);
      });
    }
    it(`${look.id}/${look.mode}: disabled text is quieter than caption text`, () => {
      const on = (token: DsToken) => contrast(parseHex(look.tokens[token]), parseHex(look.tokens['--ds-surface']));
      expect(on('--ds-text-disabled')).toBeLessThan(on('--ds-text-tertiary'));
    });
  }
});
