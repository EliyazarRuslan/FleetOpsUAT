import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBoxClasses } from '@/lib/flatLayout/boxGuard';
import { listFlatFiles } from '@/lib/flatLayout/flatFiles';

const root = join(__dirname, '../../../..');
const LTA_FLAT_FILES = listFlatFiles(['src/app/(dashboard)/lta-inspections']);

describe('flat LTA inspections', () => {
  it('opts the page into the flat layout', () => {
    expect(readFileSync(join(__dirname, 'page.tsx'), 'utf8')).toContain('<Page layout="flat"');
  });

  it('sweeps the LTA files by glob', () => {
    expect(LTA_FLAT_FILES).toContain('src/app/(dashboard)/lta-inspections/_components/LtaTable.tsx');
    expect(LTA_FLAT_FILES).toContain('src/app/(dashboard)/lta-inspections/loading.tsx');
    expect(LTA_FLAT_FILES.some((f) => f.includes('.test.'))).toBe(false);
  });

  it.each(LTA_FLAT_FILES)('%s has no box classes', (file) => {
    expect(findBoxClasses(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });
});
