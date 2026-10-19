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
