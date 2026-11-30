import { describe, it, expect } from 'vitest';
import { deriveVehicleOutcome, effectiveVehicleOutcome, OUTSOURCE_TYPE_MESSAGE, staysOnPageAfterSubmit } from './vehicleOutcome';

const open = { locked: false, jobStatus: 'IN_PROGRESS' };

describe('effectiveVehicleOutcome', () => {
  it('keeps an explicit pick', () => {
    expect(effectiveVehicleOutcome({ ...open, picked: 'RETURNED', hasReplacement: true })).toBe('RETURNED');
    expect(effectiveVehicleOutcome({ ...open, picked: 'WORKSHOP', hasReplacement: false })).toBe('WORKSHOP');
  });

  it('defaults to WORKSHOP when a replacement is out, else stays unanswered', () => {
    expect(effectiveVehicleOutcome({ ...open, picked: '', hasReplacement: true })).toBe('WORKSHOP');
    expect(effectiveVehicleOutcome({ ...open, picked: '', hasReplacement: false })).toBe('');
  });

  it('mirrors the job status on a filed (locked) visit', () => {
    expect(effectiveVehicleOutcome({ picked: '', hasReplacement: true, locked: true, jobStatus: 'COMPLETED' })).toBe('RETURNED');
    expect(effectiveVehicleOutcome({ picked: '', hasReplacement: false, locked: true, jobStatus: 'WORKSHOP' })).toBe('WORKSHOP');
    expect(effectiveVehicleOutcome({ picked: '', hasReplacement: false, locked: true, jobStatus: 'READY_RETURN' })).toBe('WORKSHOP');
    expect(effectiveVehicleOutcome({ picked: '', hasReplacement: true, locked: true, jobStatus: 'IN_PROGRESS' })).toBe('');
  });
});

describe('deriveVehicleOutcome', () => {
  const base = { picked: '' as const, replacementVehicle: '', replacementDecision: null, locked: false, jobStatus: 'IN_PROGRESS', isRecoveryVisit: true, workshopName: '', pairs: [], towVendor: '', outsourceType: '' as const };

  it('hides and sends nothing on a detailing visit', () => {
    const out = deriveVehicleOutcome({ ...base, isRecoveryVisit: false, replacementVehicle: 'SMC1A' });
    expect(out).toMatchObject({ show: false, payload: undefined, parkedAtWorkshop: false, missingError: undefined });
  });

  it('requires an answer on a recovery visit with no replacement', () => {
    const out = deriveVehicleOutcome(base);
    expect(out.show).toBe(true);
    expect(out.payload).toBeUndefined();
    expect(out.missingError).toBeTruthy();
    expect(out.errors).toEqual({ vehicleOutcome: out.missingError });
  });

  it('defaults to WORKSHOP from a replacement unless the decision was NONE', () => {
    expect(deriveVehicleOutcome({ ...base, replacementVehicle: 'SMC1A' })).toMatchObject({ payload: 'WORKSHOP', parkedAtWorkshop: true, missingError: undefined });
    expect(deriveVehicleOutcome({ ...base, replacementVehicle: 'SMC1A', replacementDecision: 'NONE' }).payload).toBeUndefined();
  });

  it('asks for and requires the workshop only when sent to a workshop', () => {
    const sent = deriveVehicleOutcome({ ...base, picked: 'WORKSHOP' });
    expect(sent.askWorkshop).toBe(true);
    expect(sent.errors.workshopName).toBeTruthy();
    expect(sent.workshopPayload).toBeUndefined();
    const named = deriveVehicleOutcome({ ...base, picked: 'WORKSHOP', workshopName: ' MV Changi ' });
    expect(named.errors).toEqual({});
    expect(named.workshopPayload).toBe('MV Changi');
    const fixed = deriveVehicleOutcome({ ...base, picked: 'RETURNED', workshopName: 'MV Changi' });
    expect(fixed.askWorkshop).toBe(false);
    expect(fixed.workshopPayload).toBeUndefined();
  });

  it("pre-fills the workshop from the CCE's planned pair — own pair first", () => {
    const pairs = [{ workshop: 'Other WS', mine: false }, { workshop: 'MV Changi', mine: true }];
    const out = deriveVehicleOutcome({ ...base, picked: 'WORKSHOP', pairs });
    expect(out.workshopName).toBe('MV Changi');
    expect(out.workshopPayload).toBe('MV Changi');
    expect(out.errors).toEqual({});
    // Typed value wins over the plan.
    expect(deriveVehicleOutcome({ ...base, picked: 'WORKSHOP', pairs, workshopName: 'Cityauto' }).workshopPayload).toBe('Cityauto');
  });

  it('asks for and requires the vendor only when outsourced — and completes, not parks', () => {
    const out = deriveVehicleOutcome({ ...base, picked: 'OUTSOURCED', replacementVehicle: 'SMC1A' });
    expect(out).toMatchObject({ askVendor: true, askWorkshop: false, parkedAtWorkshop: false, payload: 'OUTSOURCED' });
    expect(out.errors.towVendor).toBeTruthy();
    expect(out.vendorPayload).toBeUndefined();
    const named = deriveVehicleOutcome({ ...base, picked: 'OUTSOURCED', towVendor: ' ABC Towing ', outsourceType: 'TOWING' });
    expect(named.errors).toEqual({});
    expect(named.vendorPayload).toBe('ABC Towing');
    // A vendor typed earlier is not sent for other outcomes.
    expect(deriveVehicleOutcome({ ...base, picked: 'RETURNED', towVendor: 'ABC' }).vendorPayload).toBeUndefined();
  });

  it('sends an explicit RETURNED pick', () => {
    expect(deriveVehicleOutcome({ ...base, picked: 'RETURNED', replacementVehicle: 'SMC1A' })).toMatchObject({ payload: 'RETURNED', parkedAtWorkshop: false });
  });
});

describe('staysOnPageAfterSubmit', () => {
  it('stays only for a scope-only completion that is not a workshop park', () => {
    expect(staysOnPageAfterSubmit({ jobCompleted: false }, { parkedAtWorkshop: false })).toBe(true);
    expect(staysOnPageAfterSubmit({ jobCompleted: false }, { parkedAtWorkshop: true })).toBe(false);
    expect(staysOnPageAfterSubmit({ jobCompleted: true }, { parkedAtWorkshop: false })).toBe(false);
    expect(staysOnPageAfterSubmit(undefined, { parkedAtWorkshop: false })).toBe(false);
  });
});

describe('deriveVehicleOutcome — what was outsourced', () => {
  const base = { picked: 'OUTSOURCED' as const, replacementVehicle: '', replacementDecision: null, locked: false, jobStatus: 'IN_PROGRESS', isRecoveryVisit: true, workshopName: '', pairs: [], towVendor: 'ABC', outsourceType: '' as const };

  it('asks for Tyre / Battery / Towing and blocks Submit until one is picked', () => {
    const out = deriveVehicleOutcome(base);
    expect(out.askOutsourceType).toBe(true);
    expect(out.errors.outsourceType).toBe(OUTSOURCE_TYPE_MESSAGE);
    expect(OUTSOURCE_TYPE_MESSAGE).toBe('Pick what was outsourced: Tyre, Battery or Towing.');
    expect(out.outsourceTypePayload).toBeUndefined();
  });

  it('sends the picked type with the vendor', () => {
    const out = deriveVehicleOutcome({ ...base, outsourceType: 'TOWING' });
    expect(out.errors.outsourceType).toBeUndefined();
    expect(out.outsourceTypePayload).toBe('TOWING');
    expect(out.vendorPayload).toBe('ABC');
  });

  it('never asks or sends a type for another outcome', () => {
    const out = deriveVehicleOutcome({ ...base, picked: 'RETURNED', outsourceType: 'TYRE' });
    expect(out.askOutsourceType).toBe(false);
    expect(out.outsourceTypePayload).toBeUndefined();
    expect(out.errors.outsourceType).toBeUndefined();
  });
});

describe('deriveVehicleOutcome — a signed form blocks the pick', () => {
  const base = { picked: 'RETURNED' as const, replacementVehicle: '', replacementDecision: null, locked: false, jobStatus: 'IN_PROGRESS', isRecoveryVisit: true, workshopName: '', pairs: [], towVendor: '', outsourceType: '' as const };

  it('shows the conflict on the outcome and blocks Submit', () => {
    const out = deriveVehicleOutcome({ ...base, formConflict: 'A signed Vehicle Exchange Form is already on this job.' });
    expect(out.errors.vehicleOutcome).toBe('A signed Vehicle Exchange Form is already on this job.');
  });

  it('no conflict, no error', () => {
    expect(deriveVehicleOutcome({ ...base, formConflict: null }).errors).toEqual({});
  });
});
