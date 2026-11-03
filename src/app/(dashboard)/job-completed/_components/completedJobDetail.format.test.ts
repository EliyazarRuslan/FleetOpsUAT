import { describe, expect, it } from 'vitest';
import { jobDateLabel, slotLabel } from './completedJobDetail.format';

describe('slotLabel', () => {
  it('maps slot codes to one-line, sentence-case labels', () => {
    expect(slotLabel('1130')).toBe('1130–1200');
    expect(slotLabel('WAITLIST')).toBe('Wait list');
  });

  it('passes unknown codes through and dashes a missing slot', () => {
    expect(slotLabel('CUSTOM')).toBe('CUSTOM');
    expect(slotLabel(null)).toBe('—');
  });
});

describe('jobDateLabel', () => {
  it('joins the date and slot on one line', () => {
    expect(jobDateLabel('2026-10-05', '1130')).toBe('5 Oct 2026 · 1130–1200');
  });

  it('shows the date alone when there is no slot', () => {
    expect(jobDateLabel('2026-10-05', null)).toBe('5 Oct 2026');
  });

  it('falls back to the slot, then a dash, when undated', () => {
    expect(jobDateLabel(null, '0930')).toBe('0930–1000');
    expect(jobDateLabel(null, null)).toBe('—');
  });
});
