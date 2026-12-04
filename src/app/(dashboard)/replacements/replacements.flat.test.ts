import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBoxClasses } from '@/lib/flatLayout/boxGuard';
import { listFlatFiles } from '@/lib/flatLayout/flatFiles';

const root = join(__dirname, '../../../..');
const FLAT_FILES = listFlatFiles([
  'src/app/(dashboard)/replacements',
  'src/components/vehicle-availability',
  'src/components/replacements',
]);

describe('flat Replacements', () => {
  it('opts the page into the flat layout', () => {
    expect(readFileSync(join(__dirname, 'page.tsx'), 'utf8')).toContain('<Page layout="flat"');
  });

  it('sweeps the Replacements files by glob', () => {
    expect(FLAT_FILES).toContain('src/components/vehicle-availability/AvailabilityRegister.tsx');
    expect(FLAT_FILES.some((f) => f.includes('.test.'))).toBe(false);
  });

  it.each(FLAT_FILES)('%s has no box classes', (file) => {
    expect(findBoxClasses(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });
});
