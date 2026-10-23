import { describe, expect, it } from 'vitest';
import { attachmentInputSchema, caseCreateSchema, statusChangeSchema, voidReportSchema } from './schemas';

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
