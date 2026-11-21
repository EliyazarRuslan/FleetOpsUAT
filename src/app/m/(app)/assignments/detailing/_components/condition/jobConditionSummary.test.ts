import { describe, expect, it } from 'vitest';
import type { ApiMark, ConditionsSection, LocalDraft } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { stageSummary } from './jobConditionSummary';

const mark = (id: string, status: ApiMark['status']): ApiMark => ({
  id, view: 'LEFT', x: 0.5, y: 0.5, damageType: 'DENT', severity: 'MINOR', note: '', status,
});

function section(marks: ApiMark[] | null, locked = false): ConditionsSection {
  return {
    sectionKey: 'cust-in',
    role: 'CHECK_IN',
    locked,
    baseline: null,
    condition: marks === null ? null : {
      id: 'c1', diagramType: 'CAR', vehicleNumber: 'SNB1234A', odometerKm: 1000, energy: 'FUEL',
      fuelEighths: 4, batteryPct: null, remarks: '', capturedAt: null, lockedAt: null, marks,
    },
  };
}

describe('stageSummary', () => {
  it('reads Not recorded when there is no condition row', () => {
    expect(stageSummary(null)).toEqual({ state: 'none', line: 'Not recorded' });
    expect(stageSummary(section(null))).toEqual({ state: 'none', line: 'Not recorded' });
  });

  it('reads No new damage for a recorded stage with no marks', () => {
    expect(stageSummary(section([]))).toEqual({ state: 'recorded', line: 'No new damage' });
  });

  it('counts marks that are not resolved, and the new ones', () => {
    const marks = [mark('a', 'NEW'), mark('b', 'PRE_EXISTING'), mark('c', 'PRE_EXISTING'), mark('d', 'RESOLVED')];
    expect(stageSummary(section(marks))).toEqual({ state: 'recorded', line: '3 marks · 1 new' });
  });

  it('leaves out the new count when nothing is new, and says mark for one', () => {
    expect(stageSummary(section([mark('a', 'PRE_EXISTING')])).line).toBe('1 mark');
  });

  it('reads Signed with the mark count once the stage is locked', () => {
    const marks = [mark('a', 'NEW'), mark('b', 'PRE_EXISTING'), mark('c', 'PRE_EXISTING')];
    expect(stageSummary(section(marks, true))).toEqual({ state: 'signed', line: 'Signed · 3 marks' });
  });

  it('reads Signed for a locked stage with no marks or no condition row', () => {
    expect(stageSummary(section([], true))).toEqual({ state: 'signed', line: 'Signed · No new damage' });
    expect(stageSummary(section(null, true))).toEqual({ state: 'signed', line: 'Signed' });
  });

  describe('with a phone draft', () => {
    const draft = (marks: ApiMark[]): LocalDraft => ({
      savedAt: 1,
      payload: {
        id: 'd1', odometerKm: 1000, energy: 'FUEL', fuelEighths: 4, batteryPct: null, remarks: '',
        gps: { status: 'UNAVAILABLE' }, capturedAt: '2026-11-20T02:00:00.000Z', marks,
      },
    });

    it('No new damage · on this phone', () => {
      expect(stageSummary(section(null), draft([]))).toEqual({ state: 'recorded', line: 'No new damage · on this phone' });
      expect(stageSummary(null, draft([]))).toEqual({ state: 'recorded', line: 'No new damage · on this phone' });
    });

    it('3 marks · 1 new · on this phone', () => {
      const marks = [mark('a', 'NEW'), mark('b', 'PRE_EXISTING'), mark('c', 'PRE_EXISTING'), mark('d', 'RESOLVED')];
      expect(stageSummary(section(null), draft(marks))).toEqual({ state: 'recorded', line: '3 marks · 1 new · on this phone' });
    });

    it('a server condition wins over a draft', () => {
      expect(stageSummary(section([mark('a', 'PRE_EXISTING')]), draft([]))).toEqual({ state: 'recorded', line: '1 mark' });
    });

    it('a signed stage still reads as signed', () => {
      expect(stageSummary(section([], true), draft([mark('a', 'NEW')]))).toEqual({ state: 'signed', line: 'Signed · No new damage' });
      expect(stageSummary(section(null, true), draft([]))).toEqual({ state: 'signed', line: 'Signed' });
    });
  });
});

describe('stageSummary when the conditions could not be loaded', () => {
  it('says Could not check for a stage nothing is known about — never Not recorded', () => {
    expect(stageSummary(null, null, true)).toEqual({ state: 'unknown', line: 'Could not check' });
  });

  it('still shows what is known: a phone draft, or the stage as last read', () => {
    const draft = { savedAt: 1, payload: { id: 'd1', marks: [] } } as unknown as LocalDraft;
    expect(stageSummary(null, draft, true).line).toBe('No new damage · on this phone');
    expect(stageSummary(section(null), null, true)).toEqual({ state: 'none', line: 'Not recorded' });
    expect(stageSummary(section([mark('a', 'NEW')]), null, true).line).toBe('1 mark · 1 new');
  });
});
