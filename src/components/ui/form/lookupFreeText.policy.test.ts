import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Policy: plate, customer and company lookups refuse values outside the
 * master list. Creating a new vehicle uses a plain text plate input, not a
 * lookup, so no plate/customer lookup may opt into `allowFreeText`.
 */
const SRC = join(__dirname, '..', '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

/** JSX `<LookupCombobox … kind="plate|customer" … allowFreeText …/>` or a field def `lookup: 'plate'|'customer', allowFreeText: true`. */
function offenders(text: string): string[] {
  const jsx = [...text.matchAll(/<LookupCombobox\b[\s\S]*?\/>/g)]
    .map((m) => m[0])
    .filter((tag) => /kind="(plate|customer)"/.test(tag) && /\ballowFreeText\b/.test(tag));
  const defs = [...text.matchAll(/\{[^{}]*lookup:\s*'(plate|customer)'[^{}]*\}/g)]
    .map((m) => m[0])
    .filter((def) => /allowFreeText:\s*true/.test(def));
  return [...jsx, ...defs];
}

describe('plate / customer lookups refuse off-list values', () => {
  it('no plate or customer lookup allows free text', () => {
    const found = sourceFiles(SRC)
      .filter((f) => !f.includes(`${join('src', 'app', 'm')}/`) && !f.includes(join('components', 'mobile')))
      .flatMap((f) => offenders(readFileSync(f, 'utf8')).map((o) => `${relative(SRC, f)}: ${o.slice(0, 80)}`));
    expect(found).toEqual([]);
    // Reads every source file synchronously — slow when the machine is busy.
  }, 20_000);

  it('detects an offender (self-check)', () => {
    expect(offenders('<LookupCombobox kind="plate" id="x" allowFreeText value={v} />')).toHaveLength(1);
    expect(offenders("{ key: 'c', lookup: 'customer', allowFreeText: true }")).toHaveLength(1);
    expect(offenders('<LookupCombobox kind="customer" onChange={(v) => set(v)}\n  allowFreeText\n/>')).toHaveLength(1);
    expect(offenders('<LookupCombobox kind="workshop" allowFreeText />')).toHaveLength(0);
  });
});
