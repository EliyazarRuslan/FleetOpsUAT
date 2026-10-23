import { describe, expect, it } from 'vitest';
import {
  HOLD_OVERRIDE_MIN, classifyHoldRow, holdCaseHref, holdHeadline, holdOverrideSchema, parseHoldConflict, worstHold,
  type HoldRow,
} from './bookingHold';

const row = (over: Partial<HoldRow> = {}): HoldRow => ({
  id: 'c1', incident_no: 'ACC-2026-00012', status: 'REPORTED', severity: null, section: 'Active Backlog', ...over,
});

describe('classifyHoldRow — incident cases', () => {
  it.each([
    ['MAJOR, reported', { severity: 'MAJOR' }, 'BLOCK'],
    ['towed', { status: 'TOWED' }, 'BLOCK'],
    ['in workshop', { status: 'IN_WORKSHOP', severity: 'MINOR' }, 'BLOCK'],
    ['under repair', { status: 'UNDER_REPAIR' }, 'BLOCK'],
    ['quality check', { status: 'QC', severity: 'MINOR' }, 'BLOCK'],
    ['minor, reported', { severity: 'MINOR' }, 'WARN'],
    ['reported, no severity yet', {}, 'WARN'],
    ['repaired & cleared', { status: 'CLOSED', severity: 'MAJOR' }, 'NONE'],
  ] as const)('%s → %s', (_label, over, level) => {
    expect(classifyHoldRow(row(over as Partial<HoldRow>))).toBe(level);
  });
});

describe('classifyHoldRow — legacy cases (no incident no.)', () => {
  const legacy = (section: string | null) => row({ incident_no: null, status: null, severity: null, section });

  it('never blocks, even in the workshop band', () => {
    expect(classifyHoldRow(legacy('In Workshop'))).toBe('WARN');
  });

  it.each([
    'Active Backlog', 'In Workshop', 'AETOS (PENDING FOR ARRANGEMENT)', 'CERTIS (PENDING FOR ARRANGEMENT)',
    'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
  ])('warns while the repair is still open (%s)', (section) => {
    expect(classifyHoldRow(legacy(section))).toBe('WARN');
  });

  it.each([
    'REPAIR DONE PENDING FOR BILLING', '- TO CHECK / BILL UPON CLOSE RENTAL -',
    'Repudiate Case TO CHECK / BILL UPON CLOSE RENTAL -', 'Repair Completed', 'Case done and MX Closed', 'Some typo band',
  ])('stays quiet once repaired / billing only / unknown (%s)', (section) => {
    expect(classifyHoldRow(legacy(section))).toBe('NONE');
  });

  it('a NULL section is not an open repair', () => {
    expect(classifyHoldRow(legacy(null))).toBe('NONE');
  });
});

describe('worstHold', () => {
  it('is NONE for no rows', () => {
    expect(worstHold('SBA1234A', [])).toEqual({
      level: 'NONE', plate: 'SBA1234A', caseId: null, incidentNo: null, status: null, severity: null,
    });
  });

  it('BLOCK beats WARN; the first row of a level wins (rows arrive newest first)', () => {
    const hold = worstHold('SBA1234A', [
      row({ id: 'w', severity: 'MINOR' }),
      row({ id: 'b1', incident_no: 'ACC-2026-00002', status: 'TOWED' }),
      row({ id: 'b2', incident_no: 'ACC-2026-00001', status: 'QC' }),
    ]);
    expect(hold).toEqual({
      level: 'BLOCK', plate: 'SBA1234A', caseId: 'b1', incidentNo: 'ACC-2026-00002', status: 'TOWED', severity: null,
    });
  });

  it('a legacy warning shows its section-derived status and no incident no.', () => {
    const hold = worstHold('SBA1234A', [row({ id: 'l', incident_no: null, status: null, section: 'In Workshop' })]);
    expect(hold).toMatchObject({ level: 'WARN', caseId: 'l', incidentNo: null, status: 'IN_WORKSHOP' });
  });

  it('drops cleared rows', () => {
    expect(worstHold('X1', [row({ status: 'CLOSED' })]).level).toBe('NONE');
  });
});

describe('holdOverrideSchema', () => {
  it(`needs a reason of at least ${HOLD_OVERRIDE_MIN} characters after trimming`, () => {
    expect(holdOverrideSchema.safeParse({ reason: '   too short ' }).success).toBe(false);
    expect(holdOverrideSchema.safeParse({ reason: ' Customer accepted, minor scratch only ' }).data)
      .toEqual({ reason: 'Customer accepted, minor scratch only' });
  });

  it('rejects unknown keys and over-long reasons', () => {
    expect(holdOverrideSchema.safeParse({ reason: 'x'.repeat(20), extra: 1 }).success).toBe(false);
    expect(holdOverrideSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
  });
});

describe('client helpers', () => {
  const hold = { level: 'BLOCK', plate: 'SBA1234A', caseId: 'c9', incidentNo: 'ACC-2026-00009', status: 'UNDER_REPAIR', severity: 'MAJOR' } as const;

  it('links to the incident drawer', () => {
    expect(holdCaseHref('c 9')).toBe('/accidents?tab=incidents&case=c%209');
  });

  it('headline names the incident, plate and stage', () => {
    expect(holdHeadline(hold)).toBe('SBA1234A has open accident case ACC-2026-00009 (Under repair).');
    expect(holdHeadline({ ...hold, incidentNo: null, status: 'REPORTED' })).toBe('SBA1234A has an open accident case (Reported).');
  });

  it('parses a 409 ACCIDENT_HOLD body, and nothing else', () => {
    const body = { success: false, error: 'blocked', code: 'ACCIDENT_HOLD', ...hold, canOverride: true };
    expect(parseHoldConflict(409, body)).toEqual({ hold, canOverride: true, message: 'blocked' });
    expect(parseHoldConflict(409, { code: 'DUPLICATE_JOB' })).toBeNull();
    expect(parseHoldConflict(400, body)).toBeNull();
    expect(parseHoldConflict(409, null)).toBeNull();
  });
});

describe('drift: the register says repaired but the incident status never followed (M2)', () => {
  it('an open incident case in a Repair Done band is held as QC (BLOCK) — never NONE', () => {
    const row = { id: 'c9', incident_no: 'ACC-2026-00009', status: 'UNDER_REPAIR', severity: 'MINOR', section: 'Repair Completed' };
    expect(classifyHoldRow(row)).toBe('BLOCK');
    expect(worstHold('SBA1234A', [row])).toMatchObject({ level: 'BLOCK', status: 'QC' });
    expect(classifyHoldRow({ ...row, status: 'REPORTED', section: 'REPAIR DONE PENDING FOR BILLING' })).toBe('BLOCK');
    expect(classifyHoldRow({ ...row, status: 'CLOSED' })).toBe('NONE');
  });
});
