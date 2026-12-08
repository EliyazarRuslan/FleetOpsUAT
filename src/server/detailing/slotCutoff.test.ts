import { describe, expect, it } from 'vitest';
import { isPastCutoff, SLOT_CUTOFFS_MIN } from './slotCutoff';

// 2026-12-09 11:05 SGT = 03:05 UTC.
const at = (hhmm: string) => new Date(`2026-12-09T${hhmm}:00+08:00`);

describe('isPastCutoff', () => {
  it('keeps the workshop cut-off times', () => {
    expect(SLOT_CUTOFFS_MIN).toEqual({ '0930': 660, '1130': 840 });
  });

  it('closes 09:30 after 11:00 and 11:30 after 14:00 on the same SGT day', () => {
    expect(isPastCutoff('0930', '2026-12-09', at('10:59'))).toBe(false);
    expect(isPastCutoff('0930', '2026-12-09', at('11:00'))).toBe(true);
    expect(isPastCutoff('1130', '2026-12-09', at('14:00'))).toBe(true);
  });

  it('never closes 13:30, other lanes or another day', () => {
    expect(isPastCutoff('1330', '2026-12-09', at('20:00'))).toBe(false);
    expect(isPastCutoff('WAITLIST', '2026-12-09', at('20:00'))).toBe(false);
    expect(isPastCutoff('0930', '2026-12-10', at('20:00'))).toBe(false);
  });
});
