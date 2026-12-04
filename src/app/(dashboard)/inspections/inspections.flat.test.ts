import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBoxClasses } from '@/lib/flatLayout/boxGuard';
import { listFlatFiles } from '@/lib/flatLayout/flatFiles';

const root = join(__dirname, '../../../..');
const INSPECTIONS_FLAT_FILES = listFlatFiles(['src/app/(dashboard)/inspections', 'src/components/inspection']);

describe('flat Inspections', () => {
  it('opts the list page into the flat layout', () => {
    expect(readFileSync(join(__dirname, 'page.tsx'), 'utf8')).toContain('<Page layout="flat"');
  });

  it('opts the detail page into the flat layout', () => {
    expect(readFileSync(join(__dirname, '[id]/page.tsx'), 'utf8')).toContain('<Page layout="flat"');
  });

  it('sweeps the Inspections files by glob', () => {
    expect(INSPECTIONS_FLAT_FILES).toContain('src/app/(dashboard)/inspections/[id]/_components/SubmitSection.tsx');
    expect(INSPECTIONS_FLAT_FILES).toContain('src/components/inspection/SignatureCanvas.tsx');
    expect(INSPECTIONS_FLAT_FILES.some((f) => f.includes('.test.'))).toBe(false);
  });

  it.each(INSPECTIONS_FLAT_FILES)('%s has no box classes', (file) => {
    expect(findBoxClasses(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });
});
