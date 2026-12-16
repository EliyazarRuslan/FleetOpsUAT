import { describe, expect, it } from 'vitest';
import { earlyEarnedSummary, earlyResultTone, fmtSgd, jobStatusTone, plannerDayLine, slotMeter, slotTileFoot } from './plannerDisplay';

describe('plannerDayLine', () => {
  it('does not add a weekday to a placeholder or impossible date', () => {
    expect(plannerDayLine('1900-01-01')).toBe('—');
    expect(plannerDayLine('2026-02-30')).toBe('2026-02-30');
  });
  it('names the weekday and the job count', () => {
    expect(plannerDayLine('2026-11-29', 46)).toBe('Sunday 29 Nov 2026 · 46 jobs');
    expect(plannerDayLine('2026-11-28', 1)).toBe('Saturday 28 Nov 2026 · 1 job');
  });
  it('leaves the count out while the board loads', () => {
    expect(plannerDayLine('2026-11-29')).toBe('Sunday 29 Nov 2026');
  });
});

describe('slotMeter', () => {
  it('reads booked of capacity with a clamped fill', () => {
    expect(slotMeter(8, 9)).toEqual({ pct: 89, tone: 'neutral', label: '8 of 9 booked', full: false });
    expect(slotMeter(9, 9)).toEqual({ pct: 100, tone: 'warning', label: '9 of 9 booked', full: true });
    expect(slotMeter(11, 9)).toEqual({ pct: 100, tone: 'danger', label: '11 of 9 booked', full: true });
    expect(slotMeter(0, 7)?.pct).toBe(0);
  });
  it('is null for an uncapped lane', () => {
    expect(slotMeter(3)).toBeNull();
    expect(slotMeter(3, 0)).toBeNull();
  });
});

describe('slotTileFoot', () => {
  it('counts free slots, then Full, then over', () => {
    expect(slotTileFoot(8, 9)).toEqual({ text: '1 slot free', tone: 'neutral' });
    expect(slotTileFoot(5, 7)).toEqual({ text: '2 slots free', tone: 'neutral' });
    expect(slotTileFoot(9, 9)).toEqual({ text: 'Full', tone: 'warning' });
    expect(slotTileFoot(10, 9)).toEqual({ text: '1 over', tone: 'danger' });
    expect(slotTileFoot(4)).toBeNull();
  });
});

describe('jobStatusTone', () => {
  it.each([
    ['PENDING', 'neutral'],
    ['IN_PROGRESS', 'info'],
    ['WORKSHOP', 'warning'],
    ['READY_RETURN', 'warning'],
    ['COMPLETED', 'success'],
    ['FAILED', 'danger'],
    ['CANCELLED', 'muted'],
    [null, 'neutral'],
  ])('%s → %s', (status, tone) => {
    expect(jobStatusTone(status)).toBe(tone);
  });
});

describe('money and early job results', () => {
  it('formats SGD with two decimals', () => {
    expect(fmtSgd(25)).toBe('SGD 25.00');
    expect(fmtSgd(1234.5)).toBe('SGD 1,234.50');
    expect(fmtSgd(-12)).toBe('-SGD 12.00');
    expect(fmtSgd(-0.001)).toBe('SGD 0.00');
  });
  it('tones the result by whether it pays', () => {
    expect(earlyResultTone('ON_TIME')).toBe('success');
    expect(earlyResultTone('RESTORED')).toBe('success');
    expect(earlyResultTone('LATE')).toBe('warning');
    expect(earlyResultTone('SCHEDULED')).toBe('muted');
    expect(earlyResultTone('UNTAGGED')).toBe('muted');
  });
  it('totals what the paid states earn', () => {
    expect(earlyEarnedSummary(['ON_TIME', 'RESTORED', 'LATE', 'SCHEDULED'], 25)).toBe('2 earned · SGD 50.00');
    expect(earlyEarnedSummary([], 25)).toBe('0 earned · SGD 0.00');
  });
});
