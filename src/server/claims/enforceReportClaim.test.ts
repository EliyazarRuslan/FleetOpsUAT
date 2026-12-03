import { describe, it, expect } from 'vitest';
import { enforceReportClaim } from './enforceReportClaim';

describe('enforceReportClaim', () => {
  it('keeps an allowed tier and pays it flat (an old phone that added $2 is corrected)', () => {
    expect(enforceReportClaim({ majorJobClaim: '40', totalTripAllowance: 42 }, 'claim40'))
      .toEqual({ majorJobClaim: '40', totalTripAllowance: 40, adjustment: null });
  });

  it('lowers $40 to $25 and pays $25 flat', () => {
    expect(enforceReportClaim({ majorJobClaim: '40', totalTripAllowance: 40 }, 'claim25'))
      .toEqual({ majorJobClaim: '25', totalTripAllowance: 25, adjustment: { from: 'claim40', to: 'claim25' } });
  });

  it('drops an ineligible tier and falls back to $2 per detail', () => {
    expect(enforceReportClaim({ majorJobClaim: '25', totalTripAllowance: 25, numberOfDetail: 2 }, null))
      .toEqual({ majorJobClaim: undefined, totalTripAllowance: 4, adjustment: { from: 'claim25', to: null } });
  });

  it('never changes the SRT $32 tier, which also pays flat', () => {
    expect(enforceReportClaim({ majorJobClaim: '32', totalTripAllowance: 34 }, null))
      .toEqual({ majorJobClaim: '32', totalTripAllowance: 32, adjustment: null });
  });

  it('pays $2 per detail without a claim', () => {
    expect(enforceReportClaim({ majorJobClaim: undefined, totalTripAllowance: 6, numberOfDetail: 3 }, null))
      .toEqual({ majorJobClaim: undefined, totalTripAllowance: 6, numberOfDetail: 3, adjustment: null });
  });

  it('leaves the total unset when the phone sent none', () => {
    expect(enforceReportClaim({ majorJobClaim: '25' }, 'claim25'))
      .toEqual({ majorJobClaim: '25', totalTripAllowance: undefined, adjustment: null });
  });

  it('collapses a legacy multi-tier CSV to the one allowed tier', () => {
    expect(enforceReportClaim({ majorJobClaim: '12,25', totalTripAllowance: 39 }, 'claim12'))
      .toEqual({ majorJobClaim: '12', totalTripAllowance: 12, adjustment: { from: 'claim25', to: 'claim12' } });
  });
});

describe('Same Trip follower', () => {
  it('forces 0 details, no tier and a $0 total, recording the dropped tier', () => {
    expect(
      enforceReportClaim({ majorJobClaim: '25', numberOfDetail: 3, totalTripAllowance: 25 }, 'claim25', { sameTrip: true }),
    ).toEqual({ majorJobClaim: undefined, totalTripAllowance: 0, numberOfDetail: 0, adjustment: { from: 'claim25', to: null } });
  });

  it('records no adjustment when the phone sent no tier, and still zeroes the total', () => {
    const r = enforceReportClaim({ numberOfDetail: 1 }, null, { sameTrip: true });
    expect(r).toMatchObject({ totalTripAllowance: 0, numberOfDetail: 0, adjustment: null });
  });

  it('is unchanged without the option', () => {
    expect(enforceReportClaim({ majorJobClaim: '25', numberOfDetail: 1, totalTripAllowance: 25 }, 'claim25').totalTripAllowance).toBe(25);
  });
});
