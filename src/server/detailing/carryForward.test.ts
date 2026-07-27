import { describe, expect, it } from 'vitest';
import { hasAssignedCcr } from './carryForward';

describe('hasAssignedCcr', () => {
  it('returns false for null/empty/invalid JSON', () => {
    expect(hasAssignedCcr(null)).toBe(false);
    expect(hasAssignedCcr(undefined)).toBe(false);
    expect(hasAssignedCcr('')).toBe(false);
    expect(hasAssignedCcr('not-json')).toBe(false);
    expect(hasAssignedCcr('{}')).toBe(false);
  });

  it('returns false when no pair has a ccr', () => {
    expect(hasAssignedCcr('[]')).toBe(false);
    expect(hasAssignedCcr(JSON.stringify([{ workshop: 'Vicom', scope: 'LTA Inspection' }]))).toBe(false);
    expect(hasAssignedCcr(JSON.stringify([{ workshop: 'Vicom', scope: 'x', ccr: '' }]))).toBe(false);
    expect(hasAssignedCcr(JSON.stringify([{ workshop: 'Vicom', scope: 'x', ccr: '   ' }]))).toBe(false);
  });

  it('returns true when any pair has a non-empty ccr', () => {
    expect(hasAssignedCcr(JSON.stringify([{ workshop: 'Vicom', scope: 'x', ccr: 'Ken Ng' }]))).toBe(true);
    expect(
      hasAssignedCcr(
        JSON.stringify([
          { workshop: 'Indeco', scope: 'AVP renewal' },
          { workshop: 'Vicom', scope: 'y', ccr: 'Ben Chua' },
        ]),
      ),
    ).toBe(true);
  });
});
