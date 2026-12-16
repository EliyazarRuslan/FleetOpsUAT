import { readFileSync } from 'node:fs';

const tokens = new Map<string, string>();
for (const file of ['src/app/theme/themes.generated.css', 'src/app/globals.css']) {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // Read light defaults only. Scoped overrides can redeclare the same names.
  for (const [, block] of css.matchAll(/^(?:@theme|:root)\s*\{([^}]*)\}/gm)) {
    for (const [, name, value] of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      tokens.set(name, value.trim());
    }
  }
}

export function resolveToken(name: string): string {
  const chain = new Set<string>();
  let current = name;
  while (!chain.has(current)) {
    chain.add(current);
    const value = tokens.get(current);
    if (value === undefined) throw new Error(`Missing color token ${current}`);
    const alias = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
    if (!alias) return value;
    current = alias[1];
  }
  throw new Error(`Color token cycle: ${[...chain, current].join(' -> ')}`);
}

export const darkCss = readFileSync('src/app/dark.css', 'utf8');
export const darkBlock = darkCss.match(/:root\[data-mode="dark"\]\s*\{([^}]+)\}/)?.[1] ?? '';
/** Hex value of a token in the dark block (color-mix values are not parseable — not tested). */
export function darkToken(name: string): string {
  const value = darkBlock.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6});`))?.[1];
  if (!value) throw new Error(`Missing hex dark token ${name}`);
  return value;
}
