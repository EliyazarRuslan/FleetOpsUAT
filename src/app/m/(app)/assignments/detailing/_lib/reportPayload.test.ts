import { describe, expect, it } from 'vitest';
import { EMPTY_FORM } from './formDefaults';
import { buildReportPayload, buildSavePayload, purposeOfDetailCsv } from './reportPayload';
import type { FormState, VehicleExpenseRow } from '../_components/types';

const form: FormState = {
  ...EMPTY_FORM,
  agreementNo: 'A',
  agreementStatus: 'ACTIVE',
  detailingJobId: 'J1',
  dispatchId: 'D1',
  detailNo: 'CRSVC1',
  purposeOfDetail: ['Servicing', ' Servicing ', '', 'Other'],
  vehicleNumber: 'SGL1',
  replacementVehicle: 'SKX9',
  replacementVepNumber: ' V2 ',
  vepNumber: ' V1 ',
  actionTaken: ' Washed ',
  remarks: 'ok',
  numberOfDetail: '2',
  detailReason: ' two cars ',
  overtimeStart: '17:30',
};
const row: VehicleExpenseRow = { type: 'PETROL', amount: '10', billable: 'NO', ccrClaim: 'YES', photoUrls: [], forVehicle: 'USER' };

describe('purposeOfDetailCsv', () => {
  it('trims, drops blanks and de-duplicates', () => {
    expect(purposeOfDetailCsv(form.purposeOfDetail)).toBe('Servicing,Other');
  });
});

describe('buildSavePayload', () => {
  it('sends the job columns and the draft without linkage ids; photos only when present', () => {
    const p = buildSavePayload({ form, expenseRows: [row], photoUrls: [], checklistUploaded: {} });
    expect(p.purposeOfDetail).toBe('Servicing,Other');
    expect(p.draft).not.toHaveProperty('detailingJobId');
    expect(p.draft).not.toHaveProperty('dispatchId');
    expect(JSON.stringify(p)).not.toContain('agreement');
    expect(p.draft).not.toHaveProperty('expenses');
    expect(p.draft.expensesJson).toBe(JSON.stringify([row]));
    expect(p).not.toHaveProperty('photoUrls');
    expect(p).not.toHaveProperty('checklistPhotos');
    const withPhotos = buildSavePayload({ form, expenseRows: [], photoUrls: ['/u/1'], checklistUploaded: { front: ['/u/2'] } });
    expect(withPhotos.photoUrls).toEqual(['/u/1']);
    expect(withPhotos.checklistPhotos).toEqual({ front: ['/u/2'] });
  });
});

describe('buildReportPayload', () => {
  const base = {
    form,
    clientReportId: 'cr-1',
    visitSeq: 2,
    replacementDecision: null,
    expenseRows: [row],
    claim: { majorJobClaim: '25', totalTripAllowance: 29 },
    autoOvertimeEnd: '18:05',
    outcome: { payload: 'WORKSHOP' as const, workshopPayload: 'MV', vendorPayload: undefined, outsourceTypePayload: undefined },
    photoUrls: [],
    checklistUploaded: {},
  };

  it('carries the report fields with the same trimming / defaults as before', () => {
    const p = buildReportPayload(base);
    expect(p).toMatchObject({
      clientReportId: 'cr-1',
      detailingJobId: 'J1',
      visitSeq: 2,
      dispatchId: 'D1',
      purposeOfDetail: 'Servicing,Other',
      vepNumber: 'V1',
      replacementVepNumber: 'V2',
      numberOfDetail: 2,
      detailReason: 'two cars',
      majorJobClaim: '25',
      totalTripAllowance: 29,
      overtimeStart: '17:30',
      overtimeEnd: '18:05',
      actionTaken: 'Washed',
      vehicleOutcome: 'WORKSHOP',
      workshopName: 'MV',
    });
    expect(p.photoUrls).toBeUndefined();
    expect(p.checklistPhotos).toBeUndefined();
    expect(p.vehicleExpenses).toHaveLength(1);
  });

  it('drops the replacement VEP and expense plate when replacement is NONE', () => {
    const p = buildReportPayload({ ...base, replacementDecision: 'NONE', visitSeq: null });
    expect(p.replacementVepNumber).toBeUndefined();
    expect(p.visitSeq).toBeUndefined();
  });

  it('sends what was outsourced alongside the vendor', () => {
    const p = buildReportPayload({
      ...base,
      outcome: { payload: 'OUTSOURCED' as const, workshopPayload: undefined, vendorPayload: 'ABC', outsourceTypePayload: 'TOWING' as const },
    });
    expect(p).toMatchObject({ vehicleOutcome: 'OUTSOURCED', towVendor: 'ABC', outsourceType: 'TOWING' });
    expect(buildReportPayload(base)).not.toHaveProperty('outsourceType', expect.anything());
  });

  it('carries the sign-gates marker on every report (I4) — the body is built once, so queued reports carry it too', () => {
    expect(buildReportPayload(base).signGates).toBe(true);
  });

  it('carries the stays-out choice made at the Submit press only when declared (I3)', () => {
    expect(buildReportPayload({ ...base, replacementStaysOut: true }).replacementStaysOut).toBe(true);
    expect(buildReportPayload({ ...base, replacementStaysOut: false }).replacementStaysOut).toBeUndefined();
    expect(buildReportPayload(base).replacementStaysOut).toBeUndefined();
  });
});
