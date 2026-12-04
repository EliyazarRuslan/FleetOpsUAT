import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBoxClasses } from '@/lib/flatLayout/boxGuard';
import { listFlatFiles } from '@/lib/flatLayout/flatFiles';

const root = join(__dirname, '../../../..');
const FILES = listFlatFiles(['src/app/(dashboard)/vehicle-checks']);

describe('flat Vehicle checks', () => {
  it('opts both page renders into the flat layout', () => {
    const page = readFileSync(join(__dirname, 'page.tsx'), 'utf8');
    expect(page.match(/<Page layout="flat"/g)?.length).toBe(2);
    expect(page).not.toMatch(/<Page>/);
  });

  it('sweeps the folder by glob', () => {
    expect(FILES).toContain('src/app/(dashboard)/vehicle-checks/_components/assessment/AssessmentPanel.tsx');
    expect(FILES).toContain('src/app/(dashboard)/vehicle-checks/_components/CheckDetailBody.tsx');
    expect(FILES.some((f) => f.includes('.test.'))).toBe(false);
  });

  it.each(FILES)('%s has no box classes', (file) => {
    expect(findBoxClasses(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });

  it('would catch a reintroduced card', () => {
    expect(findBoxClasses('<section className="card flex p-5">')).not.toEqual([]);
  });

  it('keeps the card default in CheckDetailBody for the unswept Pre-open embed', () => {
    const src = readFileSync(join(__dirname, '_components/CheckDetailBody.tsx'), 'utf8');
    expect(src).toContain('flat = false');
    expect(src).toContain("'card flex flex-col gap-3 p-5'");
    expect(src).toContain("'flex flex-col gap-4 p-6'");
  });
});
