import { describe, expect, it } from 'vitest';
import { contrastRatio, parseCssTokens, resolveToken } from './contrast';

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });
  it('is symmetric and accepts 3-digit hex', () => {
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(contrastRatio('#000000', '#ffffff'), 5);
  });
  it('throws on a value that is not a hex colour', () => {
    expect(() => contrastRatio('rgba(0,0,0,.5)', '#fff')).toThrow();
  });
});

describe('parseCssTokens / resolveToken', () => {
  const css = `
    :root { --a: #112233; --b: var(--a); /* comment */ --c: #FFF; }
    [data-kiosk] { --a: rgba(255,255,255,0.1); }
  `;
  it('reads the first (root) declaration of each custom property and follows var() aliases', () => {
    const tokens = parseCssTokens(css);
    expect(resolveToken(tokens, '--a')).toBe('#112233');
    expect(resolveToken(tokens, '--b')).toBe('#112233');
    expect(resolveToken(tokens, '--c')).toBe('#FFF');
  });
  it('throws for a token that is not defined', () => {
    expect(() => resolveToken(parseCssTokens(css), '--missing')).toThrow(/--missing/);
  });
});
