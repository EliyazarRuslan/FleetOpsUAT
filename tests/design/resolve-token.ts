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
