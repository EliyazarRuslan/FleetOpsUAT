import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app/globals.css', 'utf8');
function token(name: string): string {
  const value = css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
  if (!value) throw new Error(`Missing color token ${name}`);
  const alias = value.match(/^var\((--[\w-]+)\)$/);
  return alias ? token(alias[1]) : value;
}
function luminance(hex: string): number {
  const rgb = hex.replace('#', '').match(/.{2}/g)!.map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(fg: string, bg: string): number {
  const a = luminance(token(fg));
  const b = luminance(token(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('FleetOps enhanced text contrast', () => {
  for (const fg of ['--color-charcoal', '--color-primary-accessible', '--color-primary-accessible-hover', '--color-neutral-500', '--color-neutral-600', '--color-gb-ink-soft']) {
    for (const bg of ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-primary-50', '--color-primary-100']) {
      it(`${fg} on ${bg} meets 7:1`, () => {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(7);
      });
    }
  }
  it('keeps gold legible on charcoal', () => {
    expect(contrast('--color-primary', '--color-charcoal')).toBeGreaterThanOrEqual(7);
  });
  it('keeps neutral badge text legible', () => {
    expect(contrast('--status-neutral-fg', '--status-neutral-bg')).toBeGreaterThanOrEqual(7);
  });
});
