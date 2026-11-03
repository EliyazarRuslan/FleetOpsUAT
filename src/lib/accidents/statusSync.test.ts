import { describe, expect, it } from 'vitest';
import { REGISTER_SECTIONS } from '@/lib/accidentCases';
import { ACCIDENT_STATUSES } from './vocabulary';
import { statusForSection } from './statusSync';

const PRE_WORKSHOP_BANDS = REGISTER_SECTIONS.BACKLOG
  .map((s) => s.key)
  .filter((k) => k !== 'In Workshop' && k !== 'REPAIR DONE PENDING FOR BILLING');

describe('statusForSection', () => {
  const REPAIRED_BANDS = [...REGISTER_SECTIONS.REPAIR_DONE.map((s) => s.key), 'REPAIR DONE PENDING FOR BILLING'];
  const OPEN = ACCIDENT_STATUSES.filter((s) => s !== 'CLOSED');

  it.each(REPAIRED_BANDS)('a repaired band (%s) takes an open case at most to QC — never CLOSED', (section) => {
    for (const s of OPEN) expect(statusForSection(s, section)).toBe('QC');
  });

  it.each(REPAIRED_BANDS)('a repaired band (%s) leaves a closed case closed (a re-save never reopens it)', (section) => {
    expect(statusForSection('CLOSED', section)).toBe('CLOSED');
  });

  it('only an explicit close (CLOSE_MX by a set-status holder) closes it', () => {
    for (const s of OPEN) expect(statusForSection(s, 'Case done and MX Closed', { allowClose: true })).toBe('CLOSED');
    expect(statusForSection('QC', 'In Workshop', { allowClose: true })).toBe('QC');
  });

  it.each([
    ['REPORTED', 'IN_WORKSHOP'],
    ['TOWED', 'IN_WORKSHOP'],
    ['IN_WORKSHOP', 'IN_WORKSHOP'],
    ['UNDER_REPAIR', 'UNDER_REPAIR'],
    ['QC', 'QC'],
    ['CLOSED', 'IN_WORKSHOP'],
  ] as const)('In Workshop: %s → %s (keeps the finer workshop stage)', (from, to) => {
    expect(statusForSection(from, 'In Workshop')).toBe(to);
  });

  it.each([
    ['REPORTED', 'REPORTED'],
    ['TOWED', 'TOWED'],
    ['IN_WORKSHOP', 'REPORTED'],
    ['UNDER_REPAIR', 'REPORTED'],
    ['QC', 'REPORTED'],
    ['CLOSED', 'REPORTED'],
  ] as const)('a pre-workshop Backlog band: %s → %s', (from, to) => {
    for (const section of PRE_WORKSHOP_BANDS) expect(statusForSection(from, section)).toBe(to);
  });

  it('an unknown band counts as Backlog (registerOfSection rule)', () => {
    expect(statusForSection('CLOSED', 'Some old band')).toBe('REPORTED');
    expect(statusForSection('TOWED', 'Some old band')).toBe('TOWED');
  });
});
