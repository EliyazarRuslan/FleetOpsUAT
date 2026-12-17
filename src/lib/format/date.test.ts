import { describe, expect, it } from 'vitest';
import { fmtCalendarDay, fmtDateTimeWithSeconds, fmtDate, fmtDateTime, fmtMonth, fmtTime, fmtUpdated, fmtDateTimeRange } from './date';

// 2026-10-09 16:29 SGT
const INSTANT = '2026-10-09T08:29:00Z';

describe('fmtDate', () => {
  it('renders an instant as its Singapore date without a leading zero', () => {
    expect(fmtDate(INSTANT)).toBe('9 Oct 2026');
  });
  it('renders a date-only string as written, never shifted by zone', () => {
    expect(fmtDate('2026-10-09')).toBe('9 Oct 2026');
    expect(fmtDate('2026-01-01')).toBe('1 Jan 2026');
  });
  it('uses three-letter months (Sep, not Sept)', () => {
    expect(fmtDate('2026-09-30')).toBe('30 Sep 2026');
  });
  it('crosses the SGT day boundary correctly', () => {
    expect(fmtDate('2026-10-08T16:05:00Z')).toBe('9 Oct 2026');
  });
  it('accepts Date objects and epoch numbers', () => {
    expect(fmtDate(new Date(INSTANT))).toBe('9 Oct 2026');
    expect(fmtDate(Date.parse(INSTANT))).toBe('9 Oct 2026');
  });
  it('returns the fallback for empty or invalid input', () => {
    expect(fmtDate(null)).toBe('');
    expect(fmtDate(undefined)).toBe('');
    expect(fmtDate('')).toBe('');
    expect(fmtDate(null, '—')).toBe('—');
  });
  it('shows unparseable free text verbatim instead of blanking it', () => {
    expect(fmtDate('TBC')).toBe('TBC');
  });
  it('parses legacy free-text dates, including "Sept"', () => {
    expect(fmtDate('2 Sept 2026')).toBe('2 Sep 2026');
    expect(fmtDate('13 Mar 2024')).toBe('13 Mar 2024');
  });
});

describe('fmtDate never invents or guesses a date', () => {
  it('keeps ambiguous or partial text verbatim', () => {
    expect(fmtDate('2')).toBe('2');
    expect(fmtDate('Mar 2024')).toBe('Mar 2024');
    // d/m/y vs m/d/y is ambiguous — do not guess.
    expect(fmtDate('03/04/2026')).toBe('03/04/2026');
  });
  it('does not roll an impossible date into the next month', () => {
    expect(fmtDate('31 Feb 2026')).toBe('31 Feb 2026');
    expect(fmtDate('2026-02-31')).toBe('2026-02-31');
  });
  it('still reads the named-month legacy forms', () => {
    expect(fmtDate('13-Mar-2024')).toBe('13 Mar 2024');
    expect(fmtDate('Mar 13, 2024')).toBe('13 Mar 2024');
    expect(fmtDate('2 September 2026')).toBe('2 Sep 2026');
  });
});

describe('zone-less timestamps', () => {
  it('reads a zone-less ISO / SQL timestamp as Singapore wall-clock time on any machine', () => {
    expect(fmtDateTime('2026-11-02T14:05:00')).toBe('2 Nov 2026, 14:05');
    expect(fmtDateTime('2026-11-02 14:05:00')).toBe('2 Nov 2026, 14:05');
    expect(fmtDate('2026-11-02T23:30:00')).toBe('2 Nov 2026');
  });
});

describe('fmtDateTime', () => {
  it('renders "9 Oct 2026, 16:29" in 24h SGT', () => {
    expect(fmtDateTime(INSTANT)).toBe('9 Oct 2026, 16:29');
  });
  it('renders midnight as 00, not 24', () => {
    expect(fmtDateTime('2026-10-08T16:05:00Z')).toBe('9 Oct 2026, 00:05');
  });
  it('falls back for empty input', () => {
    expect(fmtDateTime(null, '—')).toBe('—');
  });
});

describe('fmtTime', () => {
  it('renders the SGT wall-clock time', () => {
    expect(fmtTime(INSTANT)).toBe('16:29');
  });
});

describe('fmtMonth', () => {
  it('renders a yyyy-mm month in full', () => {
    expect(fmtMonth('2026-10')).toBe('October 2026');
  });
  it('renders the month of an instant', () => {
    expect(fmtMonth(INSTANT)).toBe('October 2026');
  });
  it('returns garbage input verbatim', () => {
    expect(fmtMonth('garbage')).toBe('garbage');
  });
});

describe('fmtUpdated', () => {
  it('renders a last-updated label', () => {
    expect(fmtUpdated(INSTANT)).toBe('Updated 16:29');
  });
  it('returns an empty string when there is no timestamp', () => {
    expect(fmtUpdated(null)).toBe('');
  });
});

describe('fmtDateTimeRange', () => {
  it('renders a job slot on one line', () => {
    expect(fmtDateTimeRange('2026-10-05', '1130–1200')).toBe('5 Oct 2026 · 1130–1200');
  });
  it('drops the slot when missing', () => {
    expect(fmtDateTimeRange('2026-10-05', null)).toBe('5 Oct 2026');
  });
});

describe('sentinel dates', () => {
  it.each([
    '1900-01-01', '1900-01-01T00:00:00.000Z', '1899-12-31', '1900-12-31 12:00:00',
    '1 Jan 1900', new Date('1900-01-01T00:00:00Z'), Date.parse('1899-12-31T12:34:00Z'),
  ])('hides the whole label for %s', value => {
    for (const format of [fmtDate, fmtDateTime, fmtTime, fmtMonth, fmtUpdated]) {
      expect(format(value)).toBe('—');
      expect(format(value, 'unknown')).toBe('unknown');
      expect(format(value, '')).toBe('');
    }
    expect(fmtDateTimeRange(value, '1130–1200')).toBe('—');
    expect(fmtDateTimeRange(value, null, 'unknown')).toBe('unknown');
  });

  it('uses the historical Singapore calendar year at the sentinel boundary', () => {
    // Midnight at +08:00 was still 31 Dec 1900 in Asia/Singapore.
    expect(fmtDate('1901-01-01T00:00:00+08:00')).toBe('—');
    expect(fmtDate('1901-01-01T00:00:00Z')).toBe('1 Jan 1901');
  });

  it('checks year-month inputs and keeps the first valid year', () => {
    expect(fmtMonth('1900-12')).toBe('—');
    expect(fmtMonth('1899-01', 'unknown')).toBe('unknown');
    expect(fmtMonth('1901-01')).toBe('January 1901');
    expect(fmtDate('1901-01-01')).toBe('1 Jan 1901');
  });
});

describe('dashboard calendar and sync timestamps', () => {
  it('uses Singapore dates, fixed September and 24-hour time including seconds', () => {
    const at = '2026-08-31T16:05:07Z';
    expect(fmtCalendarDay(at, 'short')).toBe('1 Sep');
    expect(fmtCalendarDay(at, 'weekday')).toBe('Tue');
    expect(fmtCalendarDay(at, 'long')).toBe('1 September 2026');
    expect(fmtCalendarDay(at, 'heading')).toBe('Tuesday, 1 September');
    expect(fmtDateTimeWithSeconds(at)).toBe('1 Sep 2026, 00:05:07');
    expect(fmtCalendarDay('1900-01-01', 'short')).toBe('—');
    expect(fmtDateTimeWithSeconds('1900-01-01T00:00:00')).toBe('—');
  });
});
