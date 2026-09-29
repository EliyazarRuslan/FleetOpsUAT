import { describe, it, expect } from 'vitest';
import { enforceReportClaim } from './enforceReportClaim';

describe('enforceReportClaim', () => {
  it('leaves an allowed tier and its total alone', () => {
    expect(enforceReportClaim({ majorJobClaim: '40', totalTripAllowance: 42 }, 'claim40'))
      .toEqual({ majorJobClaim: '40', totalTripAllowance: 42, adjustment: null });
  });

  it('lowers $40 to $25 and takes $15 off the trip total', () => {
    expect(enforceReportClaim({ majorJobClaim: '40', totalTripAllowance: 42 }, 'claim25'))
      .toEqual({ majorJobClaim: '25', totalTripAllowance: 27, adjustment: { from: 'claim40', to: 'claim25' } });
  });

  it('drops an ineligible tier and its amount', () => {
    expect(enforceReportClaim({ majorJobClaim: '25', totalTripAllowance: 29 }, null))
      .toEqual({ majorJobClaim: undefined, totalTripAllowance: 4, adjustment: { from: 'claim25', to: null } });
  });

  it('never touches the SRT $32 tier', () => {
    expect(enforceReportClaim({ majorJobClaim: '32', totalTripAllowance: 34 }, null))
      .toEqual({ majorJobClaim: '32', totalTripAllowance: 34, adjustment: null });
  });

  it('is a no-op without a claim', () => {
    expect(enforceReportClaim({ majorJobClaim: undefined, totalTripAllowance: 2 }, null))
      .toEqual({ majorJobClaim: undefined, totalTripAllowance: 2, adjustment: null });
  });

  it('collapses a legacy multi-tier CSV to the one allowed tier', () => {
    expect(enforceReportClaim({ majorJobClaim: '12,25', totalTripAllowance: 39 }, 'claim12'))
      .toEqual({ majorJobClaim: '12', totalTripAllowance: 14, adjustment: { from: 'claim25', to: 'claim12' } });
  });
});
