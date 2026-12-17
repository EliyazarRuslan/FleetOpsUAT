import { readdirSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

export function listSourceFiles(roots: string[], extensions: string[]): string[] {
  const files: string[] = [];

  function visit(dir: string) {
    if (relative('.', dir).split(sep).some((part) => part === 'node_modules' || part === '.next')) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile() && !entry.name.includes('.test.') && extensions.includes(extname(entry.name))) {
        files.push(relative('.', path).split(sep).join('/'));
      }
    }
  }

  roots.forEach(visit);
  return files.sort();
}
