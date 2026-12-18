import { describe, expect, it } from 'vitest';
import { confirmBodySchema, signBodySchema, unableBodySchema, voidBodySchema } from './schemas';

const documentRef = { signingId: 'doc', originalSha256: 'a'.repeat(64) };
const base = {
  ...documentRef, clientSignId: 'sign', signatureClientPhotoId: 'photo',
  name: 'René', signedAt: '2026-12-10T12:00:00+08:00', agreed: true,
};
const sign = { ...base, nricLast4: '123A' };
const unable = { ...documentRef, clientId: 'unable', reason: 'other' };

describe('signBodySchema', () => {
  it('accepts the masked identity input and printable Latin-1', () => {
    expect(signBodySchema.parse(sign)).toMatchObject({ nricLast4: '123A', name: 'René' });
    expect(signBodySchema.safeParse({ ...sign, noNric: false, designation: 'Ü'.repeat(100) }).success).toBe(true);
  });

  it('accepts UTC timestamps, defaults designation and normalizes uppercase hashes', () => {
    const signedAt = '2026-12-10T04:00:00.000Z';
    const originalSha256 = documentRef.originalSha256.toUpperCase();
    expect(signBodySchema.parse({ ...sign, signedAt, originalSha256 })).toMatchObject({
      signedAt, designation: '', originalSha256: documentRef.originalSha256,
    });
    expect(unableBodySchema.parse({ ...unable, originalSha256, note: 'test' }).originalSha256)
      .toBe(documentRef.originalSha256);
  });

  it('checks printable field lengths after trimming', () => {
    const text = 'é'.repeat(100);
    expect(signBodySchema.parse({ ...sign, name: text + ' ', designation: ' ' + text }))
      .toMatchObject({ name: text, designation: text });
  });

  it.each(['12A3', '1234', '123a', '0123A', ''])('rejects invalid last four %s', nricLast4 => {
    expect(signBodySchema.safeParse({ ...base, nricLast4 }).success).toBe(false);
  });

  it.each(['Customer’s passport at hotel', '未携带护照', 'a'.repeat(40)])('allows a trimmed ID note of %s', idNote => {
    expect(signBodySchema.parse({ ...base, noNric: true, idNote: idNote + ' ' })).toMatchObject({ idNote });
  });

  it('accepts a passport or free-text reason only on the no-NRIC branch', () => {
    for (const idNote of ['AB123', 'No ID available', 'é'.repeat(40)]) {
      expect(signBodySchema.safeParse({ ...base, noNric: true, idNote }).success).toBe(true);
    }
    for (const idNote of [undefined, '', '  ', 'a'.repeat(41)]) {
      expect(signBodySchema.safeParse({ ...base, noNric: true, idNote }).success).toBe(false);
    }
    expect(signBodySchema.safeParse({ ...sign, idNote: 'reason' }).success).toBe(false);
    expect(signBodySchema.safeParse({ ...sign, noNric: true, idNote: 'reason' }).success).toBe(false);
    expect(signBodySchema.safeParse(base).success).toBe(false);
  });

  it.each(['name', 'designation'])('gives the PDF error for non-printable %s', field => {
    for (const value of ['林', 'x\ny', 'x\n', 'x\x7f', 'a\t']) {
      const result = signBodySchema.safeParse({ ...sign, [field]: value });
      expect(result.error?.issues[0].message).toBe("Use English letters for the name (other scripts can't be printed on the PDF yet).");
    }
  });

  it.each([
    { name: '  ' }, { name: 'x'.repeat(101) }, { designation: 'x'.repeat(101) },
    { agreed: false }, { signedAt: 'tomorrow' }, { signingId: '' }, { clientSignId: '' },
    { signatureClientPhotoId: '' }, { originalSha256: 'x'.repeat(64) },
  ])('rejects invalid sign fields %j', patch => {
    expect(signBodySchema.safeParse({ ...sign, ...patch }).success).toBe(false);
  });
});

describe('unable and dashboard bodies', () => {
  it('requires a nonblank note for other and limits all notes', () => {
    for (const reason of ['customer_refused', 'signatory_absent']) {
      expect(unableBodySchema.safeParse({ ...unable, reason }).success).toBe(true);
    }
    expect(unableBodySchema.safeParse({ ...unable, note: 'x'.repeat(300) }).success).toBe(true);
    for (const note of [undefined, '   ', 'x'.repeat(301)]) {
      expect(unableBodySchema.safeParse({ ...unable, note }).success).toBe(false);
    }
    expect(unableBodySchema.safeParse({ ...unable, reason: 'unknown', note: 'why' }).success).toBe(false);
  });

  it('checks unable and void lengths after trimming', () => {
    const text = 'x'.repeat(300);
    expect(unableBodySchema.parse({ ...unable, note: text + ' ' }).note).toBe(text);
    expect(voidBodySchema.parse({ reason: text + ' ' }).reason).toBe(text);
  });

  it.each(['x', 'y', 'w', 'h'])('caps box %s at 100,000', field => {
    const box = { x: 1, y: 1, w: 1, h: 1 };
    const accepts = (value: number) => confirmBodySchema.safeParse({ signPage: 1, box: { ...box, [field]: value } }).success;
    expect(accepts(100_000)).toBe(true);
    expect(accepts(100_001)).toBe(false);
  });

  it('accepts one-based integral pages and a positive rectangle', () => {
    const box = { x: 0, y: 4.5, w: 150, h: 100 };
    expect(confirmBodySchema.parse({ signPage: 1, box })).toEqual({ signPage: 1, box });
    for (const signPage of [0, 1.5, -1]) {
      expect(confirmBodySchema.safeParse({ signPage, box }).success).toBe(false);
    }
    for (const invalid of [{ x: -1 }, { y: -1 }, { w: 0 }, { h: 0 }, { h: -1 }]) {
      expect(confirmBodySchema.safeParse({ signPage: 1, box: { ...box, ...invalid } }).success).toBe(false);
    }
  });

  it('accepts only 3–300 character void reasons', () => {
    for (const length of [2, 3, 300, 301]) {
      expect(voidBodySchema.safeParse({ reason: 'x'.repeat(length) }).success).toBe([3, 300].includes(length));
    }
    expect(voidBodySchema.safeParse({ reason: '   ' }).success).toBe(false);
  });
});
