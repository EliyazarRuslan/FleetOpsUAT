import { describe, it, expect } from 'vitest';
import {
  OUTCOME_ACTIONS,
  outcomeAction,
  outcomeFromAction,
  outcomeSummary,
  outsourcedDetail,
  parseOutsourcedDetail,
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
    ).toEqual({ outcome: 'WORKSHOP', destination: 'Ah Seng', inferred: false, outsourceType: null });
  });

  it('infers Outsourced from a tow vendor on jobs filed before outcomes were recorded', () => {
    expect(resolveVehicleOutcome({ action: null, destination: null, towVendor: 'TowCo' })).toEqual({
      outcome: 'OUTSOURCED',
      destination: 'TowCo',
      inferred: true,
      outsourceType: null,
    });
  });

  it('returns null when nothing was recorded and nothing can be inferred', () => {
    expect(resolveVehicleOutcome({ action: null, destination: null, towVendor: '  ' })).toBeNull();
  });
});

describe('outsourced type in the outcome detail', () => {
  it('writes the type ahead of the vendor', () => {
    expect(outsourcedDetail('TOWING', 'ABC Towing')).toBe('Towing · ABC Towing');
    expect(outsourcedDetail('TYRE', null)).toBe('Tyre');
    expect(outsourcedDetail('BATTERY', '  ')).toBe('Battery');
    expect(outsourcedDetail(null, 'X')).toBe('X');
    expect(outsourcedDetail(null, null)).toBeNull();
  });

  it('reads the type back, and old rows (vendor only) as no type', () => {
    expect(parseOutsourcedDetail('Battery · Jumpstart Co')).toEqual({ type: 'BATTERY', vendor: 'Jumpstart Co' });
    expect(parseOutsourcedDetail('ABC Towing')).toEqual({ type: null, vendor: 'ABC Towing' });
    expect(parseOutsourcedDetail('Towing')).toEqual({ type: 'TOWING', vendor: null });
    expect(parseOutsourcedDetail(null)).toEqual({ type: null, vendor: null });
  });

  it('summarises a typed outsourced job as before', () => {
    expect(outcomeSummary('OUTSOURCED', 'Towing · ABC')).toBe('Outsourced · Towing · ABC');
  });

  it('resolves the type off a recorded outcome, never off a workshop', () => {
    expect(resolveVehicleOutcome({ action: 'RECOVERY_OUTCOME_OUTSOURCED', destination: 'Tyre · Q', towVendor: null }))
      .toEqual({ outcome: 'OUTSOURCED', destination: 'Tyre · Q', inferred: false, outsourceType: 'TYRE' });
    expect(resolveVehicleOutcome({ action: 'RECOVERY_OUTCOME_WORKSHOP', destination: 'Tyre · Q', towVendor: null })?.outsourceType)
      .toBeNull();
    expect(resolveVehicleOutcome({ action: null, destination: null, towVendor: 'ABC' })?.outsourceType).toBeNull();
  });
});
