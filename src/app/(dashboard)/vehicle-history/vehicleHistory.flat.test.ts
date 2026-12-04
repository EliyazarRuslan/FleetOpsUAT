import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBoxClasses } from '@/lib/flatLayout/boxGuard';
import { listFlatFiles } from '@/lib/flatLayout/flatFiles';

const root = join(__dirname, '../../../..');
const VEHICLE_HISTORY_FLAT_FILES = listFlatFiles(['src/app/(dashboard)/vehicle-history']);

describe('flat Vehicle History', () => {
  it('opts every page state into the flat layout', () => {
    const page = readFileSync(join(__dirname, 'page.tsx'), 'utf8');
    expect(page).not.toMatch(/<Page>/);
    expect(page.match(/<Page layout="flat"/g)).toHaveLength(2);
  });

  it('sweeps the Vehicle History files by glob', () => {
    expect(VEHICLE_HISTORY_FLAT_FILES).toContain('src/app/(dashboard)/vehicle-history/_components/TimelineRow.tsx');
    expect(VEHICLE_HISTORY_FLAT_FILES).toContain('src/app/(dashboard)/vehicle-history/page.tsx');
    expect(VEHICLE_HISTORY_FLAT_FILES.some((f) => f.includes('.test.'))).toBe(false);
  });

  it.each(VEHICLE_HISTORY_FLAT_FILES)('%s has no box classes', (file) => {
    expect(findBoxClasses(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });
});
