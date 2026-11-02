import { describe, expect, it } from 'vitest';
import { outcomeSchema, sendSettlementSchema, vehicleStatusSchema, workshopStartSchema } from './assessmentSchemas';
import { isSigned, suggestedVehicleStatus } from './settlement';

const RV = '0x00000000000007D1';

describe('suggestedVehicleStatus', () => {
  it('Pending Repair with any bodywork / workshop line, else Available', () => {
    expect(suggestedVehicleStatus([{ kind: 'FUEL' }, { kind: 'CLEANING' }, { kind: 'STICKER' }])).toBe('Available');
    expect(suggestedVehicleStatus([])).toBe('Available');
    for (const kind of ['SCRATCH', 'DENT', 'PANEL_BEATING', 'WHOLE_CAR', 'WORKSHOP_QUOTE'] as const) {
      expect(suggestedVehicleStatus([{ kind: 'FUEL' }, { kind }])).toBe('Pending Repair');
    }
  });

  it('isSigned = READY with a signature', () => {
    expect(isSigned({ status: 'READY', signedAt: 'x' })).toBe(true);
    expect(isSigned({ status: 'READY', signedAt: null })).toBe(false);
    expect(isSigned({ status: 'SENT', signedAt: 'x' })).toBe(false);
  });
});

describe('settle schemas', () => {
  it('send: 1–5 to, 0–5 cc, valid emails, strict', () => {
    expect(sendSettlementSchema.parse({ rowVersion: RV, to: ['a@x.sg'] })).toEqual({ rowVersion: RV, to: ['a@x.sg'], cc: [] });
    expect(sendSettlementSchema.safeParse({ rowVersion: RV, to: ['a@x.sg'], bcc: ['b@x.sg'] }).success).toBe(false);
    expect(sendSettlementSchema.safeParse({ rowVersion: RV, to: ['a@x.sg\r\nBcc: e@vil.com'] }).success).toBe(false);
  });

  it('outcome: note required for DISPUTED / WAIVED only', () => {
    expect(outcomeSchema.safeParse({ rowVersion: RV, outcome: 'ACCEPTED' }).success).toBe(true);
    expect(outcomeSchema.safeParse({ rowVersion: RV, outcome: 'WAIVED', note: '  ' }).success).toBe(false);
    expect(outcomeSchema.safeParse({ rowVersion: RV, outcome: 'DISPUTED', note: 'x' }).success).toBe(true);
  });

  it('vehicle status and workshop inputs', () => {
    expect(vehicleStatusSchema.safeParse({ rowVersion: RV, status: 'Workshop' }).success).toBe(false);
    expect(workshopStartSchema.safeParse({ rowVersion: RV, workshopName: ' ' }).success).toBe(false);
    expect(workshopStartSchema.parse({ rowVersion: RV, workshopName: ' A ' }).workshopName).toBe('A');
  });
});

describe('M5 review fixes', () => {
  it('#1: unassigned coarse marks count as bodywork → Pending Repair', () => {
    expect(suggestedVehicleStatus([{ kind: 'FUEL' }], ['m9'])).toBe('Pending Repair');
    expect(suggestedVehicleStatus([{ kind: 'FUEL' }], [])).toBe('Available');
  });
});
