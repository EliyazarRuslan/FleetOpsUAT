import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mixPercent, resolveToken } from '../../../tests/design/resolve-token';
import { contrast, mix, oklch, parseHex, type Rgb } from './color';
import { contrastPairs, type Paint } from './pairs';
import { resolvedLooks } from './pinned';
import { THEME_IDS } from './recipes';
import { DS_TOKENS, type DsToken } from './tokens';

// Read the shipped percentages so a CSS or Tailwind edit cannot leave the gate stale.
const globals = readFileSync('src/app/globals.css', 'utf8');
const calendar = readFileSync('src/app/flat/command-center.css', 'utf8');
const billing = readFileSync('src/components/billing/rowActionTone.ts', 'utf8');
const button = readFileSync('src/components/ui/Button.tsx', 'utf8');
const aliases = readFileSync('src/app/theme/aliases.css', 'utf8');

function weights(mode: 'light' | 'dark') {
  const row = (tone: string) => mixPercent(billing,
    `hover:bg-[color-mix(in_srgb,var(--status-${tone}-bg)_`, `,var(--status-${tone}-fg))]`, mode);
  const rowInk = (tone: string) => mixPercent(billing,
    `hover:text-[color:color-mix(in_srgb,var(--status-${tone}-fg)_`, ',var(--color-ink))]', mode);
  return {
    band: mixPercent(globals, '--table-band-bg: color-mix(in srgb, var(--color-primary) ', ', var(--color-surface-raised));', mode),
    attention: mixPercent(globals, '--attention-bg: color-mix(in srgb, var(--color-primary) ', ', var(--color-surface-raised));', mode),
    billingInk: { success: rowInk('success'), danger: rowInk('danger'), warning: rowInk('warning'), info: rowInk('info') },
    calendar: mixPercent(calendar, 'background: color-mix(in srgb, var(--color-primary) ', ', var(--color-primary-100));', mode),
    subtle: mixPercent(aliases, '--color-primary-100: color-mix(in srgb, var(--ds-accent) ', ', var(--ds-surface));', mode),
    billing: { success: row('success'), danger: row('danger'), warning: row('warning'), info: row('info'), neutral: row('neutral') },
    gold: resolveToken('--color-gb-gold', mode),
    warning: mixPercent(button, 'active:bg-[color-mix(in_srgb,var(--status-warning-bg)_', ',var(--color-gb-gold))]', mode),
    warningRest: mixPercent(button, ' bg-[color-mix(in_srgb,var(--status-warning-bg)_', ',var(--color-surface-raised))]', mode),
    dangerRest: mixPercent(button, ' bg-[color-mix(in_srgb,var(--status-danger-bg)_', ',var(--color-surface-raised))]', mode),
    danger: mixPercent(button, 'active:bg-[color-mix(in_srgb,var(--status-danger-bg)_', ',var(--color-danger))]', mode),
  };
}

// Preserve the CSS pins verbatim. Convert label inks and composite translucent
// table stripes and glass over a card only when measuring contrast.
function painted(value: Paint, surface: string): Rgb {
  if (typeof value !== 'string') {
    // CSS keeps fractional sRGB channels throughout nested color-mix() calls.
    const [a, pct, b] = value.mix;
    const top = painted(a, surface);
    const bottom = painted(b, surface);
    const channel = (i: number) => (top[i] * pct + bottom[i] * (100 - pct)) / 100;
    return [channel(0), channel(1), channel(2)];
  }
  const label = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  if (label) return oklch(Number(label[1]), Number(label[2]), Number(label[3]));
  const tint = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  if (tint) return mix([Number(tint[1]), Number(tint[2]), Number(tint[3])], parseHex(surface), Number(tint[4]));
  return parseHex(value);
}

function rounded([r, g, b]: Rgb): Rgb {
  return [Math.round(r), Math.round(g), Math.round(b)];
}

describe('contrast matrix: every look, both modes, no exemptions', () => {
  const looks = resolvedLooks();
  it('checks the actual ink and surface aliases on attention chips and table bands', () => {
    expect(globals).toMatch(/--attention-fg:\s*var\(--status-warning-fg\)/);
    expect(globals).toMatch(/--status-warning-fg:\s*var\(--ds-status-warning-text\)/);
    expect(globals).toMatch(/--color-surface-raised:\s*var\(--ds-surface\)/);
    expect(globals).toMatch(/color:\s*var\(--color-ink\);\s*background:\s*var\(--table-band-bg\)/);
  });
  it('uses strong accent ink for today on selected day hover', () => {
    expect(calendar).toMatch(/\.flat-cal-day\.flat-selected:hover\s*\{[^}]*--color-primary-accessible: var\(--ds-accent-strong\);/);
  });
  it('covers every look in both modes', () => {
    expect(looks.map((l) => `${l.id}/${l.mode}`).sort()).toEqual(THEME_IDS.flatMap((id) => [`${id}/dark`, `${id}/light`]).sort());
  });
  for (const look of looks) {
    it(`${look.id}/${look.mode} defines every token`, () => {
      expect(Object.keys(look.tokens).sort()).toEqual([...DS_TOKENS].sort());
    });
    const pairs = contrastPairs(look.tokens, look.mode, look.id, weights(look.mode));
    it(`${look.id}/${look.mode} covers every distinct pair`, () => {
      expect(pairs).toContainEqual({
        label: '--ds-chrome-mark on --ds-chrome-bg', min: 4.5,
        fg: look.tokens['--ds-chrome-mark'], bg: look.tokens['--ds-chrome-bg'],
      });
      expect(new Set(pairs.map(({ label }) => label)).size).toBe(look.mode === 'light' ? 148 : 147);
    });
    for (const pair of pairs) {
      it(`${look.id}/${look.mode}: ${pair.label} ≥ ${pair.min}:1`, () => {
        const surface = look.tokens['--ds-surface'];
        const fg = painted(pair.fg, surface);
        const bg = painted(pair.bg, surface);
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(pair.min);
        if (typeof pair.bg !== 'string') {
          expect(contrast(rounded(fg), rounded(bg))).toBeGreaterThanOrEqual(pair.min);
        }
      });
      const state = pair.state;
      if (state) {
        it(`${look.id}/${look.mode}: ${pair.label} state distinct from rest ≥ ${state.min}:1`, () => {
          const surface = look.tokens['--ds-surface'];
          const rest = painted(state.rest, surface);
          const bg = painted(pair.bg, surface);
          expect(contrast(rest, bg)).toBeGreaterThanOrEqual(state.min);
          expect(contrast(rounded(rest), rounded(bg))).toBeGreaterThanOrEqual(state.min);
        });
      }
    }
    it(`${look.id}/${look.mode}: disabled text is quieter than caption text`, () => {
      const on = (token: DsToken) => contrast(parseHex(look.tokens[token]), parseHex(look.tokens['--ds-surface']));
      expect(on('--ds-text-disabled')).toBeLessThan(on('--ds-text-tertiary'));
    });
  }
});
