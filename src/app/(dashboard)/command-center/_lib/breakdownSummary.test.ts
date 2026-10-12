import { describe, expect, it } from 'vitest';
import { breakdownCardJob, stripBreakdownPrefix } from './breakdownSummary';

describe('stripBreakdownPrefix', () => {
  it.each([
    ['Breakdown job from Command Center: Tow to workshop', 'Tow to workshop'],
    ['breakdown job from command center:   Flat tyre', 'Flat tyre'],
    ['Breakdown job from Command Center', null],
    ['Breakdown job from Command Center: ', null],
    ['Battery flat', 'Battery flat'],
    ['  ', null],
    [null, null],
    [undefined, null],
  ])('%j → %j', (raw, out) => {
    expect(stripBreakdownPrefix(raw)).toBe(out);
  });
});

describe('breakdownCardJob', () => {
  it('maps a case to a board card with a clean summary and the case status', () => {
    expect(
      breakdownCardJob({
        id: 'b1',
        status: 'IN_PROGRESS',
        urgency: 'HIGH',
        summary: 'Breakdown job from Command Center: Engine light',
        assignedCce: null,
        vehicle: { vehicleNumber: 'SBA1A', cceOwner: 'Amy' },
      }),
    ).toEqual({
      id: 'b1',
      vehicleNumber: 'SBA1A',
      company: null,
      jobScope: 'Engine light',
      jobPic: 'Amy',
      status: 'IN_PROGRESS',
    });
  });

  it('defaults to OPEN and prefers the assigned CCE', () => {
    const card = breakdownCardJob({ id: 'b2', summary: 'Breakdown job from Command Center', assignedCce: 'Bob' });
    expect(card).toMatchObject({ vehicleNumber: null, jobScope: null, jobPic: 'Bob', status: 'OPEN' });
  });
});
