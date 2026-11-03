import { describe, it, expect } from 'vitest';
import {
  OUTCOME_ACTIONS,
  outcomeAction,
  outcomeFromAction,
  outcomeSummary,
  resolveVehicleOutcome,
} from './vehicleOutcome';

describe('outcome ↔ history action', () => {
  it('round-trips every outcome through its action kind', () => {
    for (const outcome of ['RETURNED', 'WORKSHOP', 'OUTSOURCED'] as const) {
      expect(outcomeFromAction(outcomeAction(outcome))).toBe(outcome);
    }
  });

  it('keeps action kinds inside the VARCHAR(40) column and RECOVERY_ namespace', () => {
    for (const a of OUTCOME_ACTIONS) {
      expect(a.length).toBeLessThanOrEqual(40);
      expect(a.startsWith('RECOVERY_')).toBe(true);
    }
  });

  it('ignores unrelated actions', () => {
    expect(outcomeFromAction('RECOVERY_ASSIGNED')).toBeNull();
    expect(outcomeFromAction(null)).toBeNull();
  });
});

describe('outcomeSummary', () => {
  it('names the destination when there is one', () => {
    expect(outcomeSummary('WORKSHOP', 'Ah Seng Motor')).toBe('Sent to workshop · Ah Seng Motor');
    expect(outcomeSummary('OUTSOURCED', ' ')).toBe('Outsourced');
    expect(outcomeSummary('RETURNED', null)).toBe('Fixed on site');
  });
});

describe('resolveVehicleOutcome', () => {
  it('prefers the outcome the SRT recorded', () => {
    expect(
      resolveVehicleOutcome({ action: 'RECOVERY_OUTCOME_WORKSHOP', destination: 'Ah Seng', towVendor: 'TowCo' }),
    ).toEqual({ outcome: 'WORKSHOP', destination: 'Ah Seng', inferred: false });
  });

  it('infers Outsourced from a tow vendor on jobs filed before outcomes were recorded', () => {
    expect(resolveVehicleOutcome({ action: null, destination: null, towVendor: 'TowCo' })).toEqual({
      outcome: 'OUTSOURCED',
      destination: 'TowCo',
      inferred: true,
    });
  });

  it('returns null when nothing was recorded and nothing can be inferred', () => {
    expect(resolveVehicleOutcome({ action: null, destination: null, towVendor: '  ' })).toBeNull();
  });
});
