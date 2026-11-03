import { describe, expect, it } from 'vitest';
import type { RosterDay } from '@/lib/breakdownRoster/types';
import { blankDay } from './rosterGrid.helpers';
import { EMPTY_DRAFT, draftCount, draftToDayInputs, overlayDraft, setDraftCell } from './rosterDraft';

const day = (date: string, patch: Partial<RosterDay> = {}): RosterDay => ({ ...blankDay(date), ...patch });

describe('setDraftCell', () => {
  it('records a change without mutating the previous draft', () => {
    const original = day('2026-10-01', { main: 'u-yong' });
    const next = setDraftCell(EMPTY_DRAFT, '2026-10-01', 'main', 'u-ken', original);
    expect(next).toEqual({ '2026-10-01': { main: 'u-ken' } });
    expect(EMPTY_DRAFT).toEqual({});
  });

  it('drops a cell edited back to its saved value, and the date once empty', () => {
    const original = day('2026-10-01', { main: 'u-yong', remarks: 'PH swap' });
    const a = setDraftCell(EMPTY_DRAFT, '2026-10-01', 'main', 'u-ken', original);
    const b = setDraftCell(a, '2026-10-01', 'remarks', 'x', original);
    const c = setDraftCell(b, '2026-10-01', 'main', 'u-yong', original);
    expect(c).toEqual({ '2026-10-01': { remarks: 'x' } });
    expect(setDraftCell(c, '2026-10-01', 'remarks', ' PH swap ', original)).toEqual({});
  });

  it('treats "" as no one for a date the DB has no row for', () => {
    expect(setDraftCell(EMPTY_DRAFT, '2026-10-02', 'main', '', undefined)).toEqual({});
    expect(setDraftCell(EMPTY_DRAFT, '2026-10-02', 'standby2', 'u-ken', undefined)).toEqual({ '2026-10-02': { standby2: 'u-ken' } });
  });
});

describe('draftCount', () => {
  it('counts changed cells across dates', () => {
    expect(draftCount(EMPTY_DRAFT)).toBe(0);
    expect(draftCount({ '2026-10-01': { main: 'a', remarks: 'b' }, '2026-10-02': { standby3: '' } })).toBe(3);
  });
});

describe('overlayDraft', () => {
  it('lays draft values over saved days and creates rows for new dates', () => {
    const days = [day('2026-10-01', { main: 'u-yong', standby2: 'u-ken' })];
    const out = overlayDraft(days, { '2026-10-01': { main: '' }, '2026-10-03': { remarks: 'typing ' } });
    expect(out).toEqual([
      day('2026-10-01', { main: null, standby2: 'u-ken' }),
      day('2026-10-03', { remarks: 'typing ' }),
    ]);
    expect(days[0].main).toBe('u-yong');
  });

  it('returns the same array when the draft is empty', () => {
    const days = [day('2026-10-01')];
    expect(overlayDraft(days, EMPTY_DRAFT)).toBe(days);
  });
});

describe('draftToDayInputs', () => {
  it('builds one full PUT row per changed date, sorted, keeping untouched columns', () => {
    const days = [day('2026-10-05', { main: 'u-yong', standby2: 'u-ken', remarks: 'keep' })];
    const inputs = draftToDayInputs({ '2026-10-05': { standby2: '' }, '2026-10-02': { main: 'u-ken', remarks: '  ' } }, days);
    expect(inputs).toEqual([
      { date: '2026-10-02', main: 'u-ken', standby2: null, standby3: null, remarks: null },
      { date: '2026-10-05', main: 'u-yong', standby2: null, standby3: null, remarks: 'keep' },
    ]);
  });

  it('is empty for an empty draft', () => {
    expect(draftToDayInputs(EMPTY_DRAFT, [])).toEqual([]);
  });
});
