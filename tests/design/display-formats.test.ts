import ts from 'typescript';
import { beforeAll, expect, it } from 'vitest';
import { allowed, scopeLines } from './scan';

// Load the shared file cache once before timing each formatter check.
beforeAll(() => {
  scopeLines('dashboard');
  scopeLines('lib');
}, 30_000);

// /v and voucherHtml live outside dashboard roots. Exclude document writers,
// mobile/offline displays and persisted work-order text by path.
const documentPath = /\/(?:mobile|offline|exports?|pdf|xlsx|csv)\/|(?:Export|Pdf|PDF|Csv|Xlsx|voucherHtml)\.tsx?$/;
const money = /\bformatSgd\s*\(|S\$|\$\$\{|['"]\$['"]\s*\+|\+\s*['"]\$['"]|\bfmtMoneyLegacy\b|['"]?style['"]?\s*:\s*['"]currency['"]/;
const date = /\b(?:fmtSgDateTime|fmtSgTime|fmtIsoDayLabel)\b|\.toLocale(?:Date|Time)?String\s*\(|\bIntl\.DateTimeFormat\s*\(/;

// JSX text may precede the prefix. A template substitution in HTML built
// with backticks, on the other hand, is not a literal dollar sign.
function jsxDollars(file: string, source: string) {
  const hits: string[] = [];
  if (!file.endsWith('.tsx') || !/\$\s*[{<]/.test(source)) return hits;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (ts.isJsxText(node) && /\$\s*$/.test(node.text)) {
      hits.push(file + ':' + (tree.getLineAndCharacterOfPosition(node.getStart()).line + 1));
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

// These are storage and scheduling formats, not dashboard labels. Keep
// scanning other helpers in the same files (e.g. limousineTrip instant labels).
function machineFormat(file: string, line: string, rule: 'money' | 'date') {
  if (file === 'src/lib/limousineCharges.ts') return /function formatSgd|const whole = Math.floor|S\$\$\{whole\}/.test(line);
  if (rule === 'money') {
    if (file === 'src/lib/limoInvoice/draft.ts') return line.includes('Cancellation charge -');
    if (file === 'src/lib/limousineRates.ts') return line.startsWith('const sgd =');
    if (file === 'src/lib/limousineRateLog.ts') return line.includes("return kind === 'money' ?");
    return false;
  }
  if (file === 'src/lib/sgTime.ts') {
    // Only the original machine/legacy entry points. Dashboard callers are checked above.
    return /const (?:DATE_TIME|TIME_ONLY) =|(?:date|^\s*)\.toLocale(?:Date|Time)String|fmtSgDateTime\(|fmtSgTime\(|fmtIsoDayLabel\(/.test(line);
  }
  if (file === 'src/lib/limousineTrip.ts') return line.startsWith('const SG_YYMMDD ='); // job code
  if (file === 'src/lib/maintenance/rules.ts') return line.startsWith('const singaporeDateFormatter =');
  if (file === 'src/lib/claimEligibility.ts') return line.includes('d.toLocaleTimeString('); // API reason
  return file === 'src/app/(dashboard)/settings/_lib/cronSchedule.ts' && line.includes('const parts = new Intl.DateTimeFormat');
}

function violations(rule: 'money' | 'date') {
  const pattern = rule === 'money' ? money : date;
  return [...scopeLines('dashboard'), ...scopeLines('lib')].flatMap(([file, lines]) => {
    if (!/\.tsx?$/.test(file) || documentPath.test(file) || file === 'src/lib/maximo/intent.ts' || file === 'src/lib/format/' + (rule === 'money' ? 'number' : 'date') + '.ts') return [];
    const jsx = rule === 'money' ? jsxDollars(file, lines.join('\n')) : [];
    const hits = lines.flatMap((line, index) => {
      const fixedDollars = rule === 'money' && !file.startsWith('src/lib/')
        // Stock incentive names are catalogue keys used for ledger matching and saves.
        && file !== 'src/components/incentives/time-record/types.ts'
        && !line.includes('.replace(') && /\$\d/.test(line);
      if ((!fixedDollars && !pattern.test(line)) || /^\s*(?:\/\/|\/?\*|\{\/\*)/.test(line)) return [];
      if (machineFormat(file, line, rule)) return [];
      if (allowed(line, rule) || allowed(lines[index - 1] ?? '', rule)) return [];
      return [`${file}:${index + 1}: ${line.trim()}`];
    });
    return [...jsx, ...hits];
  });
}

it('rejects dollar templates, JSX prefixes, legacy calls and currency styles', () => {
  for (const token of ['mid $${n}', "'$' + n", '"$"+n', 'fmtMoneyLegacy(x)', "style: 'currency'"]) {
    expect(token).toMatch(money);
  }
  expect(jsxDollars('tag.tsx', '<><b>Take back ${amount}</b><span>$</span></>')).toHaveLength(2);
  expect('`SGD ${value}`').not.toMatch(money);
});

it('uses shared dashboard money formatters', () => {
  expect(violations('money')).toEqual([]);
});

it('uses shared Singapore date and time formatters', () => {
  expect(violations('date')).toEqual([]);
});
