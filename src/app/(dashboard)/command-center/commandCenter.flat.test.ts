import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findBoxClasses } from '@/lib/flatLayout/boxGuard';
import { CC_FLAT_FILES } from './commandCenterFlatFiles';

const root = join(__dirname, '../../../..');

describe('flat Command Center', () => {
  it('opts the page into the flat layout', () => {
    expect(readFileSync(join(__dirname, 'page.tsx'), 'utf8')).toContain('layout="flat"');
  });

  it('opens the Add job dialog flat (the dialog portals outside the page, so it takes the prop)', () => {
    expect(readFileSync(join(__dirname, 'page.tsx'), 'utf8')).toMatch(/<CreateJobModal[^>]*layout="flat"/);
  });

  it('sweeps every Command Center .tsx file by glob, not by a hand list', () => {
    // Files no hand list ever carried: a new file is checked the day it lands.
    expect(CC_FLAT_FILES).toContain('src/app/(dashboard)/command-center/_components/slot-table/SlotJobRow.tsx');
    expect(CC_FLAT_FILES).toContain('src/components/command-center/RosterTodayButton.tsx');
    expect(CC_FLAT_FILES).toContain('src/components/command-center/backlog/WaitListSection.tsx');
    expect(CC_FLAT_FILES).toContain('src/components/dashboard/SlaBreachBanner.tsx');
    expect(CC_FLAT_FILES.some((f) => f.includes('.test.'))).toBe(false);
    expect(CC_FLAT_FILES.length).toBeGreaterThan(110);
  });

  it.each(CC_FLAT_FILES)('%s has no box classes', (file) => {
    expect(findBoxClasses(readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });
});
