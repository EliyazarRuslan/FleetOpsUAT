/**
 * Lists the .tsx files a flat module guard test sweeps for box classes.
 * Recursive over each root (a directory relative to `base`), skips *.test.tsx,
 * drops anything in `exclude`, and returns sorted `base`-relative paths with
 * forward slashes. `base` defaults to the repo root.
 */
import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

const REPO_ROOT = join(__dirname, '../../..');

export function listFlatFiles(roots: string[], exclude: string[] = [], base: string = REPO_ROOT): string[] {
  const found = roots.flatMap((dir) =>
    readdirSync(join(base, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .map((f) => `${dir}/${f.split(sep).join('/')}`),
  );
  const skip = new Set(exclude);
  return [...new Set(found)].filter((f) => !skip.has(f)).sort();
}
