import { readFileSync } from 'node:fs';

const tokens = new Map<string, string>();
const dark = new Map<string, string>();
for (const file of ['src/app/theme/themes.generated.css', 'src/app/theme/aliases.css', 'src/app/globals.css']) {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // Only charcoal roots participate. Scoped looks and fixed panels redeclare the same names.
  const roots = /^\s*(?:@theme|:root(\[data-mode=['"]dark['"]\](?::not\(\[data-theme\]\))?)?)\s*\{([^}]*)\}/gm;
  for (const [, darkSelector, block] of css.matchAll(roots)) {
    const target = darkSelector ? dark : tokens;
    for (const [, name, value] of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      target.set(name, value.trim());
    }
  }
}

export function resolveToken(name: string, mode: 'light' | 'dark' = 'light'): string {
  const chain = new Set<string>();
  let current = name;
  while (!chain.has(current)) {
    chain.add(current);
    const value = (mode === 'dark' ? dark.get(current) : undefined) ?? tokens.get(current);
    if (value === undefined) throw new Error(`Missing color token ${current}`);
    const alias = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
    if (!alias) return value;
    current = alias[1];
  }
  throw new Error(`Color token cycle: ${[...chain, current].join(' -> ')}`);
}

export const darkCss = readFileSync('src/app/dark.css', 'utf8');
export function darkToken(name: string): string {
  const value = resolveToken(name, 'dark');
  if (!/^#[0-9A-Fa-f]{6}$/.test(value)) throw new Error(`Missing hex dark token ${name}`);
  return value;
}

/** Read a CSS or Tailwind sRGB mix weight, including its screen-only dark override. */
export function mixPercent(source: string, start: string, end: string, mode: 'light' | 'dark') {
  const value = source.split(start)[1]?.split(end)[0];
  const match = /^(?:var\((--[\w-]+),\s*(\d+)%\)|(\d+)%)$/.exec(value);
  if (!match || !source.includes(start + value + end)) throw new Error('Missing mix weight after ' + start);
  const [, name, fallback, fixed] = match;
  if (!name) return Number(fixed);
  if (mode === 'light') return Number(fallback);
  const override = resolveToken(name, mode);
  if (!/^\d+%$/.test(override)) throw new Error('Invalid dark weight for ' + name);
  return parseInt(override, 10);
}
