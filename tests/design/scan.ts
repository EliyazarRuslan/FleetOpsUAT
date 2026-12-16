import { readdirSync, readFileSync } from 'node:fs';
import postcss from 'postcss';
import { listSourceFiles } from './source-files';

type Scope = 'kit' | 'dashboard' | 'lib' | 'guide';
type CssRule = { file: string; selector: string; body: string };

const roots = {
  guide: ['src/app/guide'],
  lib: ['src/lib'],
  kit: ['src/components/ui', 'src/components/layout'],
  dashboard: ['src/app/(dashboard)', 'src/app/flat', 'src/app/theme', 'src/components'],
};

function sourceFiles(scope: Scope, extensions: string[]) {
  const files = listSourceFiles(roots[scope], extensions);
  if (scope !== 'dashboard') return files;
  const appCss = readdirSync('src/app', { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.css') && !entry.name.includes('.test.'))
    .map((entry) => 'src/app/' + entry.name);
  return [...appCss, ...files.filter((file) => !/^src\/components\/(mobile|runner)\//.test(file))].sort();
}

// Each guard scans the whole scope; read the tree once per test file, not once per guard.
const linesByScope = new Map<Scope, ReadonlyArray<readonly [string, readonly string[]]>>();

export function scopeLines(scope: Scope) {
  const cached = linesByScope.get(scope);
  if (cached) return cached;
  const read = sourceFiles(scope, ['.ts', '.tsx', '.css'])
    .map((file) => [file, readFileSync(file, 'utf8').split('\n')] as const);
  linesByScope.set(scope, read);
  return read;
}

export function allowed(line: string, rule: string): boolean {
  const marker = line.match(/(?:\/\/|\/\*)\s*polish-allow:([\w-]+)\s+([^*]*)/);
  return marker?.[1] === rule && (marker[2].match(/\b[\w-]+\b/g)?.length ?? 0) >= 3;
}

export function scanScope(scope: Scope, pattern: RegExp, rule: string): string[] {
  const match = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''));
  return scopeLines(scope).flatMap(([file, lines]) => {
    return lines.flatMap((line, index) => {
      if (!match.test(line) || allowed(line, rule) || allowed(lines[index - 1] ?? '', rule)) return [];
      return [`${file}:${index + 1}: ${line.trim()}`];
    });
  });
}

export function cssRules(scope: Scope, include: (rule: postcss.Rule) => boolean = () => true): CssRule[] {
  return sourceFiles(scope, ['.css']).flatMap((file) => {
    const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    const rules: CssRule[] = [];
    root.walkRules((rule) => {
      if (!include(rule)) return;
      const body = rule.nodes.flatMap((node) =>
        node.type === 'atrule' && node.name === 'apply' ? ['@apply ' + node.params + ';'] :
        node.type === 'decl' ? [`${node.prop}: ${node.value}${node.important ? ' !important' : ''};`] : [],
      ).join(' ');
      rules.push({ file, selector: rule.selector, body });
    });
    return rules;
  });
}

export const fadedUtility = /\bopacity-(?:\d{1,2}(?:\.\d+)?(?![\d.])|\[(?:0|0?\.\d+|\d{1,2}(?:\.\d+)?%)\])/;

export function fadedDisabledRules(scope: Scope): string[] {
  return cssRules(scope)
    .filter((rule) => /:disabled|\[(?:(?:aria|data)-)?disabled\b|-disabled\b/.test(rule.selector))
    .filter(({ body }) => {
      if (/@apply/.test(body) && fadedUtility.test(body)) return true;
      return [...body.matchAll(/\bopacity:\s*([\d.]+)(%?)/g)].some(([, n, pct]) => Number(n) < (pct ? 100 : 1));
    })
    .map((rule) => `${rule.file}: ${rule.selector}`);
}
