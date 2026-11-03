import { describe, expect, it } from 'vitest';
import { fmtDate, parseDateParts } from './date';
import { isoFromParts, parseSheetDate, toIsoDateDayFirst, toUtcDateDayFirst } from './sheetDate';

/*
 * Run under both zones (the package script does not pin TZ):
 *   TZ=Asia/Singapore npx vitest run src/lib/format/sheetDate.test.ts
 *   TZ=UTC            npx vitest run src/lib/format/sheetDate.test.ts
 * Every expectation is zone-independent; the zone assertion below proves the
 * run actually exercised the zone it was given.
 */

const iso = (v: unknown, serial = false) => toIsoDateDayFirst(v, { allowSerial: serial });

describe('parseSheetDate — the reported corruption cases', () => {
  it('"13 Mar 2024" stays 13 March (not 12 March on an SGT server)', () => {
    expect(iso('13 Mar 2024')).toBe('2024-03-13');
  });
  it('"03/04/2026" is day-first: 3 April, never 4 March or 3 March', () => {
    expect(iso('03/04/2026')).toBe('2026-04-03');
  });
  it('"13/03/2026" parses instead of being lost', () => {
    expect(iso('13/03/2026')).toBe('2026-03-13');
  });
});

describe('parseSheetDate — accepted forms', () => {
  it.each([
    ['2024-03-13', '2024-03-13'],
    ['2024/3/13', '2024-03-13'],
    ['2024-03-13 10:15:00', '2024-03-13'],
    ['2024-03-13T23:59', '2024-03-13'],
    ['2024-03-12T16:00:00.000Z', '2024-03-13'], // the instant is 13 Mar in Singapore
    ['2024-03-13T00:30:00+08:00', '2024-03-13'],
    ['13-Mar-24', '2024-03-13'],
    ['13-Mar-2024', '2024-03-13'],
    ['2 Sept 2026', '2026-09-02'],
    ['2 September 2026', '2026-09-02'],
    ['Mar 13, 2024', '2024-03-13'],
    ['  1/2/2026 ', '2026-02-01'],
    ['3-4-2026', '2026-04-03'],
    ['3.4.2026', '2026-04-03'],
    ['29/02/2024', '2024-02-29'],
    ['31/12/2026', '2026-12-31'],
  ])('%s → %s', (input, expected) => {
    expect(iso(input)).toBe(expected);
  });

  it('reads Excel serials only when allowed', () => {
    expect(iso(45364, true)).toBe('2024-03-13');
    expect(iso('45364', true)).toBe('2024-03-13');
    expect(iso('45364.75', true)).toBe('2024-03-13');
    expect(iso(45364)).toBeNull();
    expect(iso('45364')).toBeNull();
  });

  it('reads a Date by its UTC components (exceljs cell convention)', () => {
    expect(iso(new Date(Date.UTC(2024, 2, 13)))).toBe('2024-03-13');
    expect(iso(new Date(Date.UTC(2024, 2, 13, 20, 0)))).toBe('2024-03-13');
    expect(iso(new Date('invalid'))).toBeNull();
  });
});

describe('parseSheetDate — never guesses', () => {
  it.each([
    '31/02/2026', // impossible
    '32/01/2026',
    '13/13/2026',
    '2026-02-30',
    '31 Feb 2026',
    'Mar 2024', // partial
    '2024',
    '03/2026',
    '3/4/26', // 2-digit numeric year is ambiguous
    '03/04-2026', // mixed separators
    'TBC',
    '-',
    '',
    '   ',
    'Smarch 3 2024',
  ])('%j → null', (input) => {
    expect(iso(input, true)).toBeNull();
  });

  it('rejects serials outside a plausible range (a bare year is not a serial)', () => {
    expect(iso(2024, true)).toBeNull();
    expect(iso('2024', true)).toBeNull();
    expect(iso(9999, true)).toBeNull();
    expect(iso(100000, true)).toBeNull();
  });

  it('rejects non-date types', () => {
    expect(parseSheetDate(null)).toBeNull();
    expect(parseSheetDate(undefined)).toBeNull();
    expect(parseSheetDate(true)).toBeNull();
    expect(parseSheetDate({})).toBeNull();
  });
});

describe('helpers', () => {
  it('builds ISO strings from components', () => {
    expect(isoFromParts({ y: 2026, m: 4, d: 3 })).toBe('2026-04-03');
  });
  it('gives UTC midnight for Prisma @db.Date', () => {
    expect(toUtcDateDayFirst('03/04/2026')?.toISOString()).toBe('2026-04-03T00:00:00.000Z');
    expect(toUtcDateDayFirst('nope')).toBeNull();
  });
});

describe('built on parseDateParts', () => {
  it.each(['2024-03-13', '2024-03-12T16:00:00.000Z', '2024-03-13 10:15', '13-Mar-24', '2 Sept 2026', 'Mar 13, 2024'])(
    'agrees with the display parser on %j',
    (input) => {
      expect(parseSheetDate(input)).toEqual(parseDateParts(input));
    },
  );
  it('reads numeric D/M/YYYY day-first only here; display stays strict', () => {
    expect(iso('03/04/2026')).toBe('2026-04-03');
    expect(parseDateParts('03/04/2026')).toBeNull();
    expect(fmtDate('03/04/2026')).toBe('03/04/2026');
  });
  it('never passes a number to parseDateParts (epoch millis)', () => {
    expect(parseSheetDate(45364)).toBeNull();
  });
});

describe('zone guard', () => {
  it('ran in the zone it was given (if TZ is set)', () => {
    const tz = process.env.TZ;
    if (tz === 'Asia/Singapore') expect(new Date(2024, 0, 1).getTimezoneOffset()).toBe(-480);
    if (tz === 'UTC') expect(new Date(2024, 0, 1).getTimezoneOffset()).toBe(0);
  });
});
