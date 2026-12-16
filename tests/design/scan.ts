import { readdirSync, readFileSync } from 'node:fs';
import postcss from 'postcss';
import { listSourceFiles } from './source-files';

type Scope = 'kit' | 'dashboard';
type CssRule = { file: string; selector: string; body: string };

const roots = {
  kit: ['src/components/ui', 'src/components/layout'],
  dashboard: ['src/app/(dashboard)', 'src/app/flat', 'src/app/theme', 'src/components'],
};

function sourceFiles(scope: Scope, extensions: string[]) {
  const files = listSourceFiles(roots[scope], extensions);
  if (scope === 'kit') return files;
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

export function scanScope(scope: Scope, pattern: RegExp, rule: string): string[] {
  const match = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''));
  const marker = 'polish-allow:' + rule;
  const allowed = (line: string) => line.split(/[\s*/]+/).includes(marker);
  return scopeLines(scope).flatMap(([file, lines]) => {
    return lines.flatMap((line, index) => {
      if (!match.test(line) || allowed(line) || allowed(lines[index - 1] ?? '')) return [];
      return [`${file}:${index + 1}: ${line.trim()}`];
    });
  });
}

export function cssRules(scope: Scope): CssRule[] {
  return sourceFiles(scope, ['.css']).flatMap((file) => {
    const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    const rules: CssRule[] = [];
    root.walkRules((rule) => {
      const body = rule.nodes.flatMap((node) =>
        node.type === 'decl' ? [`${node.prop}: ${node.value}${node.important ? ' !important' : ''};`] : [],
      ).join(' ');
      rules.push({ file, selector: rule.selector, body });
    });
    return rules;
  });
}

export function fadedDisabledRules(scope: Scope): string[] {
  return cssRules(scope)
    .filter((rule) => /:disabled|\[disabled\]|\[aria-disabled|-disabled\b/.test(rule.selector))
    .filter((rule) => /opacity:\s*(?:0?\.\d+|0)\s*(?:!important\s*)?(?:;|$)/.test(rule.body))
    .map((rule) => `${rule.file}: ${rule.selector}`);
}
