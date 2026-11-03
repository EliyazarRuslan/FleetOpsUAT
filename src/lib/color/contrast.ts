/**
 * WCAG 2.x colour-contrast helpers, plus a tiny reader for the custom
 * properties in globals.css so tests can check token pairs (badge text on
 * badge wash) without a browser.
 */

function channels(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Not a hex colour: ${hex}`);
  const full = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two hex colours, 1 to 21. Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Custom-property declarations in a stylesheet, first declaration wins — the
 * :root / @theme values come first in globals.css; later scoped overrides
 * (TV mode, etc.) are ignored.
 */
export function parseCssTokens(css: string): ReadonlyMap<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const entries = [...withoutComments.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)].map((m) => [m[1], m[2].trim()] as const);
  return new Map([...entries].reverse());
}

/** A token's final value, following var(--x) aliases. */
export function resolveToken(tokens: ReadonlyMap<string, string>, name: string, depth = 0): string {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`CSS token ${name} is not defined`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  if (alias && depth < 10) return resolveToken(tokens, alias[1], depth + 1);
  return value;
}
