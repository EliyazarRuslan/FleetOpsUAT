import { describe, expect, it } from 'vitest';
import { normalizeVoucherFormData } from './normalize';

describe('normalizeVoucherFormData (old stored values read in the current shape)', () => {
  it('joins the two old remarks boxes into Remarks, skipping a blank one', () => {
    expect(normalizeVoucherFormData({
      'open.exteriorRemarks': 'Scratch on rear bumper',
      'open.interiorRemarks': 'Seat stain',
      'close.exteriorRemarks': '  ',
      'close.interiorRemarks': 'Smells of smoke',
    })).toMatchObject({
      'open.remarks': 'Exterior: Scratch on rear bumper / Interior: Seat stain',
      'close.remarks': 'Interior: Smells of smoke',
    });
  });

  it('keeps the old keys (nothing typed is lost) and never touches a Remarks already there', () => {
    const out = normalizeVoucherFormData({
      'open.exteriorRemarks': 'Old text',
      'open.remarks': 'New text',
      'close.exteriorRemarks': 'Cleared on purpose',
      'close.remarks': '',
    });
    expect(out['open.remarks']).toBe('New text');
    expect(out['close.remarks']).toBe('');
    expect(out['open.exteriorRemarks']).toBe('Old text');
  });

  it('leaves Remarks absent when both old boxes are blank', () => {
    expect(normalizeVoucherFormData({ 'open.exteriorRemarks': '', 'open.interiorRemarks': null })).not.toHaveProperty('open.remarks');
  });

  it('reads an old cashcard Y / N as Yes / No', () => {
    expect(normalizeVoucherFormData({ 'cust-in.cashcard': 'Y', 'repl-out.cashcard': 'N' })).toEqual({
      'cust-in.cashcard': 'Yes', 'repl-out.cashcard': 'No',
    });
  });

  it('reads an old sensor Yes / No as OK / Not fitted; Faulty stays', () => {
    expect(normalizeVoucherFormData({ 'open.fsens': 'Yes', 'open.rsens': 'No', 'close.fsens': 'Faulty', 'close.rsens': 'OK' })).toEqual({
      'open.fsens': 'OK', 'open.rsens': 'Not fitted', 'close.fsens': 'Faulty', 'close.rsens': 'OK',
    });
  });

  it('touches only those keys: Yes / No elsewhere is a current answer', () => {
    const data = { 'open.spareTyre': 'No', 'open.digitalCard': 'Yes', 'cust-in.items': 'Y', 'open.fsens.detail': 'No' };
    expect(normalizeVoucherFormData(data)).toBe(data);
  });

  it('returns the very same object when nothing is old, and never mutates its input', () => {
    const current = { 'open.remarks': 'x', 'cust-in.cashcard': 'Yes', 'open.fsens': 'Not fitted' };
    expect(normalizeVoucherFormData(current)).toBe(current);
    const old = Object.freeze({ 'cust-in.cashcard': 'Y' });
    expect(normalizeVoucherFormData(old)).not.toBe(old);
    expect(old['cust-in.cashcard']).toBe('Y');
  });
});
