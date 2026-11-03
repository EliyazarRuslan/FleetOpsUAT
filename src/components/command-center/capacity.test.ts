import { describe, expect, it } from 'vitest';
import { capacityState } from './capacity';

describe('capacityState', () => {
  it('is neutral with room to spare', () => {
    expect(capacityState(1, 15)).toEqual({ pct: 7, tone: 'neutral', note: '' });
  });
  it('warns from 80% and flags full / over', () => {
    expect(capacityState(8, 10).tone).toBe('warning');
    expect(capacityState(9, 9)).toMatchObject({ pct: 100, tone: 'danger', note: 'full' });
    expect(capacityState(11, 9)).toMatchObject({ pct: 100, tone: 'danger', note: '2 over' });
  });
});
