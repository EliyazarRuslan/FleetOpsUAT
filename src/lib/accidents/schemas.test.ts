import { describe, expect, it } from 'vitest';
import {
  attachmentInputSchema, caseCreateSchema, reportCreateSchema, revealRequestSchema, statusChangeSchema, voidReportSchema,
} from './schemas';

describe('caseCreateSchema', () => {
  it('normalises the plate and accepts the optional links', () => {
    const r = caseCreateSchema.parse({
      vehicleNo: 'sba1234a', severity: 'MAJOR', accidentAt: '2026-10-22T08:15:00+08:00',
      rentalAgreementNo: 'RA-1', driverName: 'Tan', customerId: 'C1',
    });
    expect(r.vehicleNo).toBe('SBA1234A');
  });

  it('rejects a bad plate, unknown severity and extra keys', () => {
    expect(caseCreateSchema.safeParse({ vehicleNo: '<b>' }).success).toBe(false);
    expect(caseCreateSchema.safeParse({ vehicleNo: 'SBA1234A', severity: 'HUGE' }).success).toBe(false);
    expect(caseCreateSchema.safeParse({ vehicleNo: 'SBA1234A', status: 'CLOSED' }).success).toBe(false);
  });
});

describe('statusChangeSchema', () => {
  it('takes a known status and an optional note', () => {
    expect(statusChangeSchema.parse({ to: 'TOWED', note: ' tow by AETOS ' })).toEqual({ to: 'TOWED', note: 'tow by AETOS' });
    expect(statusChangeSchema.safeParse({ to: 'FIXED' }).success).toBe(false);
  });
});

describe('attachmentInputSchema', () => {
  it('files must be uploads; a VIDEO_LINK must be an https link', () => {
    expect(attachmentInputSchema.safeParse({ kind: 'PHOTO', url: '/uploads/accidents/a.jpg' }).success).toBe(true);
    expect(attachmentInputSchema.safeParse({ kind: 'PHOTO', url: 'https://x.test/a.jpg' }).success).toBe(false);
    expect(attachmentInputSchema.safeParse({ kind: 'VIDEO_LINK', linkUrl: 'https://x.test/v' }).success).toBe(true);
    expect(attachmentInputSchema.safeParse({ kind: 'VIDEO_LINK', linkUrl: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('needs exactly the field its kind uses', () => {
    expect(attachmentInputSchema.safeParse({ kind: 'PHOTO' }).success).toBe(false);
    expect(attachmentInputSchema.safeParse({ kind: 'VIDEO_LINK', url: '/uploads/a.mp4' }).success).toBe(false);
    expect(attachmentInputSchema.safeParse({ kind: 'PHOTO', url: '/uploads/a.jpg', linkUrl: 'https://x.test' }).success).toBe(false);
  });
});

describe('voidReportSchema', () => {
  it('requires a reason', () => {
    expect(voidReportSchema.safeParse({ reason: '  ' }).success).toBe(false);
    expect(voidReportSchema.parse({ reason: 'Duplicate' }).reason).toBe('Duplicate');
  });
});

describe('reportCreateSchema', () => {
  it('needs a case or a vehicle', () => {
    expect(reportCreateSchema.safeParse({}).success).toBe(false);
    expect(reportCreateSchema.safeParse({ caseId: 'a1' }).success).toBe(true);
    expect(reportCreateSchema.parse({ vehicleNo: 'sba1234a' }).vehicleNo).toBe('SBA1234A');
    expect(reportCreateSchema.safeParse({ form: { accident: { vehicleNo: 'SBA1234A' } } }).success).toBe(true);
  });
});

describe('revealRequestSchema', () => {
  it('names the person and needs a reason', () => {
    expect(revealRequestSchema.safeParse({ target: { who: 'driver' }, reason: 'Insurer asked' }).success).toBe(true);
    expect(revealRequestSchema.safeParse({ target: { who: 'thirdParty', id: 't1' }, reason: 'x' }).success).toBe(true);
    expect(revealRequestSchema.safeParse({ target: { who: 'thirdParty' }, reason: 'x' }).success).toBe(false);
    expect(revealRequestSchema.safeParse({ target: { who: 'driver' }, reason: ' ' }).success).toBe(false);
  });
});
