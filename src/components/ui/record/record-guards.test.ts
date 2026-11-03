import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = 'src/components/ui/record';
const SOURCES = readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
  .map((f) => ({ file: f, src: readFileSync(join(DIR, f), 'utf8') }));

describe('record components stay CSP- and token-safe', () => {
  it('has the four shared components', () => {
    expect(SOURCES.map((s) => s.file).sort()).toEqual(['RecordField.tsx', 'RecordHeader.tsx', 'RecordSection.tsx', 'RecordSectionNav.tsx']);
  });

  it.each(SOURCES)('$file has no inline style props', ({ src }) => {
    expect(src).not.toMatch(/\bstyle=\{/);
  });

  it.each(SOURCES)('$file has no hardcoded hex colours', ({ src }) => {
    expect(src).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
  });

  it.each(SOURCES)('$file never truncates values or adds sticky chrome', ({ src }) => {
    expect(src).not.toMatch(/\btruncate\b/);
    expect(src).not.toMatch(/\bsticky\b/);
  });
});
