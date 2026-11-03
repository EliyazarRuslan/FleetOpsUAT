import { describe, expect, it } from 'vitest';
import { fmtDate, toISODate } from './dateField';
import { fmtDate as fmtDisplayStandard, parseDateParts } from './format/date';
import { fmtDisplayDate } from './display';
import { GENERIC_FLEET_TABS } from '@/components/fleet/tabs/genericFleetTabs';
import { toDateInput, toDisplayDate } from '@/components/fleet/tabs/fleetListing.helpers';
import { fleetSheetRows } from '@/app/api/fleet/export/exportRows';

describe('parseDateParts (strict, shared)', () => {
  it('reads ISO dates, instants in SGT, zone-less timestamps and named-month text', () => {
    expect(parseDateParts('2026-03-13')).toEqual({ y: 2026, m: 3, d: 13 });
    expect(parseDateParts('2026-11-02T16:05:00Z')).toEqual({ y: 2026, m: 11, d: 3 });
    expect(parseDateParts('2026-11-02 23:30:00')).toEqual({ y: 2026, m: 11, d: 2 });
    expect(parseDateParts('2 Sept 2026')).toEqual({ y: 2026, m: 9, d: 2 });
    expect(parseDateParts(new Date('2026-03-01T00:00:00.000Z'))).toEqual({ y: 2026, m: 3, d: 1 });
  });
  it('expands a 2-digit year on a named month to 20yy', () => {
    expect(parseDateParts('18-Mar-26')).toEqual({ y: 2026, m: 3, d: 18 });
    expect(parseDateParts('18 Mar 26')).toEqual({ y: 2026, m: 3, d: 18 });
    expect(parseDateParts('2 Sept 26')).toEqual({ y: 2026, m: 9, d: 2 });
    expect(toISODate('18-Mar-26')).toBe('2026-03-18');
    expect(fmtDate('18 Mar 26')).toBe('18 Mar 2026');
  });
  it('keeps numeric-only short years ambiguous', () => {
    for (const v of ['18/03/26', '03-18-26', '18.03.26', '31-Feb-26']) expect(parseDateParts(v), v).toBeNull();
    expect(fmtDate('18/03/26')).toBe('18/03/26');
  });
  it('returns null instead of inventing a date', () => {
    for (const v of ['2', 'Mar 2024', '03/04/2026', '31 Feb 2026', '2026-02-31', 'TBC', '#N/A', '', null, undefined]) {
      expect(parseDateParts(v as string | null | undefined), String(v)).toBeNull();
    }
  });
});

describe('toISODate — picker prefill', () => {
  it('normalises the stored forms to yyyy-mm-dd', () => {
    expect(toISODate('13 Mar 2024')).toBe('2024-03-13');
    expect(toISODate('2 Sept 2026')).toBe('2026-09-02');
    expect(toISODate('2026-03-13')).toBe('2026-03-13');
    expect(toISODate('2026-03-01T00:00:00.000Z')).toBe('2026-03-01');
  });
  it('never invents a date: an unreadable value prefills an empty picker', () => {
    for (const v of ['2', 'Mar 2024', '03/04/2026', '31 Feb 2026', '2026-02-31', 'TBC', '#N/A', '', null]) {
      expect(toISODate(v), String(v)).toBe('');
    }
  });
});

describe('dateField.fmtDate is the production display standard', () => {
  it('is the same function as lib/format/date fmtDate for stored values', () => {
    for (const v of ['2026-03-13', '13 Mar 2024', '2 Sept 2026', '03/04/2026', 'TBC', '']) {
      expect(fmtDate(v)).toBe(fmtDisplayStandard(v));
    }
    expect(fmtDate('03/04/2026')).toBe('03/04/2026');
  });
});

describe('one stored value reads the same on register tabs and the listing detail', () => {
  const registerFormat = Object.values(GENERIC_FLEET_TABS)
    .flatMap((t) => t.columns)
    .find((c) => c.type === 'date')!.format!;
  it.each(['2026-03-13', '13 Mar 2024', '2 Sept 2026', '03/04/2026'])('%s', (stored) => {
    const shown = registerFormat(stored);
    expect(fmtDisplayDate(stored)).toBe(shown);
    expect(toDisplayDate(toDateInput(stored)) || stored).toBe(shown);
  });
});

describe('fleet export dates', () => {
  it('stays yyyy-mm-dd for ISO and "2 Nov 2026" stored values', () => {
    const [row] = fleetSheetRows([{ id: '1', vehicleNumber: 'SBA1', ltaDueDate: '2026-11-02', avpDueDate: '2 Nov 2026', contractEndDate: '2 Sept 2026' }], (c) => c);
    expect(row).toMatchObject({ 'LTA due': '2026-11-02', 'AVP due': '2026-11-02', 'Contract end': '2026-09-02' });
  });
  it('exports an unreadable stored date exactly as stored, never an empty cell', () => {
    const [row] = fleetSheetRows([{ id: '1', vehicleNumber: 'SBA1', ltaDueDate: 'TBC ', avpDueDate: '03/04/2026', contractEndDate: '2026-11-02', coeEnd: null }], (c) => c);
    expect(row).toMatchObject({ 'LTA due': 'TBC', 'AVP due': '03/04/2026', 'Contract end': '2026-11-02' });
  });
});
