import { afterEach, describe, expect, it } from 'vitest';
import {
  EM_DASH,
  FLEET_MISSING_TOKENS,
  displayText,
  fmtDisplayDate,
  fmtDisplayDateTime,
  isBlank,
  isMissing,
  joinParts,
} from './display';

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('isBlank', () => {
  it.each([null, undefined, '', '   ', '\n\t'])('treats %j as blank', (v) => {
    expect(isBlank(v)).toBe(true);
  });

  it.each(['0', 0, '-', 'N/A', '#N/A', 'NA', 'NIL', 'TBC', false])('never treats %j as blank', (v) => {
    expect(isBlank(v)).toBe(false);
  });
});

describe('isMissing — placeholder table (spec §4.3)', () => {
  it('only blank values are missing with no tokens', () => {
    expect(isMissing('#N/A')).toBe(false);
    expect(isMissing('')).toBe(true);
    expect(isMissing(null)).toBe(true);
  });

  it('#N/A is missing for fleet-sourced fields, trimmed and case-insensitive', () => {
    expect(isMissing('#N/A', FLEET_MISSING_TOKENS)).toBe(true);
    expect(isMissing(' #n/a ', FLEET_MISSING_TOKENS)).toBe(true);
  });

  it('matches the whole value only, never a substring', () => {
    expect(isMissing('#N/A km', FLEET_MISSING_TOKENS)).toBe(false);
    expect(isMissing('Model #N/A', FLEET_MISSING_TOKENS)).toBe(false);
  });

  it.each(['N/A', 'n/a', 'NA', '-', 'NIL', 'nil', 'TBC', 'TBA', 'YES', 'NO', 'unknown', '0', 0])(
    'keeps %j as a real value even with the fleet tokens',
    (v) => {
      expect(isMissing(v, FLEET_MISSING_TOKENS)).toBe(false);
    },
  );

  it('FLEET_MISSING_TOKENS is exactly ["#N/A"]', () => {
    expect([...FLEET_MISSING_TOKENS]).toEqual(['#N/A']);
  });
});

describe('displayText', () => {
  it('renders the em dash for missing values', () => {
    expect(EM_DASH).toBe('—');
    expect(displayText(null)).toBe('—');
    expect(displayText('  ')).toBe('—');
    expect(displayText('#N/A', FLEET_MISSING_TOKENS)).toBe('—');
  });

  it('shows N/A, NA, "-", NIL verbatim', () => {
    expect(displayText('N/A', FLEET_MISSING_TOKENS)).toBe('N/A');
    expect(displayText('NA', FLEET_MISSING_TOKENS)).toBe('NA');
    expect(displayText('-', FLEET_MISSING_TOKENS)).toBe('-');
    expect(displayText('NIL', FLEET_MISSING_TOKENS)).toBe('NIL');
  });

  it('shows #N/A verbatim when no tokens are passed', () => {
    expect(displayText('#N/A')).toBe('#N/A');
  });

  it('keeps zero and trims surrounding whitespace', () => {
    expect(displayText(0)).toBe('0');
    expect(displayText('  Ah Hock Motor  ')).toBe('Ah Hock Motor');
  });
});

describe('fmtDisplayDate', () => {
  it('formats a date-only ISO string without shifting it', () => {
    expect(fmtDisplayDate('2026-11-02')).toBe('02 Nov 2026');
  });

  it('renders instants as their Singapore date, across the UTC day boundary', () => {
    expect(fmtDisplayDate('2026-11-02T06:05:00Z')).toBe('02 Nov 2026');
    // 16:05 UTC on 2 Nov is 00:05 SGT on 3 Nov.
    expect(fmtDisplayDate('2026-11-02T16:05:00Z')).toBe('03 Nov 2026');
    expect(fmtDisplayDate('2026-11-02T15:59:00Z')).toBe('02 Nov 2026');
    expect(fmtDisplayDate(new Date('2026-11-02T16:05:00Z'))).toBe('03 Nov 2026');
  });

  it('formats the fleet free-text forms', () => {
    expect(fmtDisplayDate('13 Mar 2024')).toBe('13 Mar 2024');
    expect(fmtDisplayDate('2 Mar 2024')).toBe('02 Mar 2024');
    expect(fmtDisplayDate('13-Mar-2024')).toBe('13 Mar 2024');
    expect(fmtDisplayDate('Mar 13, 2024')).toBe('13 Mar 2024');
  });

  it('shows September as "Sep", never "Sept"', () => {
    expect(fmtDisplayDate('2 Sept 2026')).toBe('02 Sep 2026');
    expect(fmtDisplayDate('2026-09-02')).toBe('02 Sep 2026');
    expect(fmtDisplayDate('2026-09-02T02:24:00Z')).toBe('02 Sep 2026');
    expect(fmtDisplayDate('02 Sep 2026')).toBe('02 Sep 2026');
  });

  it('returns unparseable or ambiguous text raw so meaningful legacy text is never hidden', () => {
    expect(fmtDisplayDate('TBC')).toBe('TBC');
    expect(fmtDisplayDate('N/A')).toBe('N/A');
    expect(fmtDisplayDate('2')).toBe('2');
    expect(fmtDisplayDate('Mar 2024')).toBe('Mar 2024');
    // d/m/y vs m/d/y is ambiguous — do not guess.
    expect(fmtDisplayDate('03/04/2026')).toBe('03/04/2026');
    // Rolled-over dates are not silently "corrected".
    expect(fmtDisplayDate('31 Feb 2026')).toBe('31 Feb 2026');
    expect(fmtDisplayDate('2026-02-31')).toBe('2026-02-31');
  });

  it('returns the empty value for blank and invalid Date input', () => {
    expect(fmtDisplayDate('')).toBe('—');
    expect(fmtDisplayDate(null)).toBe('—');
    expect(fmtDisplayDate(undefined)).toBe('—');
    expect(fmtDisplayDate('   ')).toBe('—');
    expect(fmtDisplayDate(new Date('nope'))).toBe('—');
    expect(fmtDisplayDate('', '')).toBe('');
  });

  it('accepts the mixed stored forms in one column (optimistic cache writes)', () => {
    expect(['2026-03-25', '25 Mar 2026'].map((v) => fmtDisplayDate(v))).toEqual(['25 Mar 2026', '25 Mar 2026']);
  });
});

describe('fmtDisplayDateTime', () => {
  it('renders "dd Mon yyyy, HH:mm" in Singapore time, 24-hour', () => {
    expect(fmtDisplayDateTime('2026-11-02T06:05:00Z')).toBe('02 Nov 2026, 14:05');
  });

  it('rolls over the SGT day boundary with h23 (never "24:05")', () => {
    expect(fmtDisplayDateTime('2026-11-02T16:05:00Z')).toBe('03 Nov 2026, 00:05');
    expect(fmtDisplayDateTime('2026-11-02T15:59:00Z')).toBe('02 Nov 2026, 23:59');
  });

  it('treats a zone-less ISO timestamp as Singapore wall-clock time', () => {
    expect(fmtDisplayDateTime('2026-11-02T14:05:00')).toBe('02 Nov 2026, 14:05');
  });

  it('shows September as "Sep"', () => {
    expect(fmtDisplayDateTime('2026-09-02T02:24:00Z')).toBe('02 Sep 2026, 10:24');
  });

  it('renders a date-only value as a date only', () => {
    expect(fmtDisplayDateTime('2026-11-02')).toBe('02 Nov 2026');
    expect(fmtDisplayDateTime('2 Sept 2026')).toBe('02 Sep 2026');
  });

  it('handles Date objects and epoch numbers', () => {
    const d = new Date('2026-11-02T06:05:00Z');
    expect(fmtDisplayDateTime(d)).toBe('02 Nov 2026, 14:05');
    expect(fmtDisplayDateTime(d.getTime())).toBe('02 Nov 2026, 14:05');
  });

  it('returns raw text when unparseable and the empty value when blank', () => {
    expect(fmtDisplayDateTime('later today')).toBe('later today');
    expect(fmtDisplayDateTime(null)).toBe('—');
    expect(fmtDisplayDateTime('')).toBe('—');
    expect(fmtDisplayDateTime(new Date(Number.NaN))).toBe('—');
    expect(fmtDisplayDateTime(undefined, 'n/a')).toBe('n/a');
  });
});

describe('joinParts', () => {
  it('drops missing parts before composing so #N/A never leaks', () => {
    expect(joinParts([{ value: '6', suffix: ' mo' }, { value: '#N/A', suffix: ' km' }], ' / ', FLEET_MISSING_TOKENS)).toBe('6 mo');
    expect(joinParts([{ value: '6', suffix: ' mo' }, { value: '10000', suffix: ' km' }], ' / ')).toBe('6 mo / 10000 km');
  });

  it('returns an empty string when every part is missing', () => {
    expect(joinParts([{ value: '#N/A', suffix: ' km' }, { value: '' }], ' ', FLEET_MISSING_TOKENS)).toBe('');
  });

  it('keeps #N/A when no tokens are given', () => {
    expect(joinParts([{ value: '#N/A', suffix: ' km' }])).toBe('#N/A km');
  });
});

describe('zone independence (host TZ must not move dates)', () => {
  it.each(['UTC', 'America/Los_Angeles', 'Asia/Singapore', 'Pacific/Kiritimati'])('same output when the host runs in %s', (tz) => {
    process.env.TZ = tz;
    expect(fmtDisplayDate('2026-11-02')).toBe('02 Nov 2026');
    expect(fmtDisplayDate('13 Mar 2024')).toBe('13 Mar 2024');
    expect(fmtDisplayDate('2 Sept 2026')).toBe('02 Sep 2026');
    expect(fmtDisplayDate('2026-11-02T16:05:00Z')).toBe('03 Nov 2026');
    expect(fmtDisplayDateTime('2026-11-02T16:05:00Z')).toBe('03 Nov 2026, 00:05');
    expect(fmtDisplayDateTime('2026-11-02T14:05:00')).toBe('02 Nov 2026, 14:05');
  });
});
