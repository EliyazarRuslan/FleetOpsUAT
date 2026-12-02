import { describe, expect, it } from 'vitest';
import {
  BACK_TO_BACK_REASON_LABELS,
  BACK_TO_BACK_REASON_OPTIONS,
  backToBackReasonLine,
  backToBackReasonSchema,
  reasonNeedsText,
} from './reasons';
import { BACK_TO_BACK_REASON_CODES } from './types';

describe('Back-To-Back reasons', () => {
  it('has the three codes with the exact labels, in order', () => {
    expect(BACK_TO_BACK_REASON_CODES).toEqual(['NOT_ON_SITE', 'CUSTOMER_REQUEST', 'OTHER']);
    expect(BACK_TO_BACK_REASON_LABELS).toEqual({
      NOT_ON_SITE: 'Replacement vehicle not on site',
      CUSTOMER_REQUEST: 'Customer request',
      OTHER: 'Other',
    });
    expect(BACK_TO_BACK_REASON_OPTIONS).toEqual([
      { value: 'NOT_ON_SITE', label: 'Replacement vehicle not on site' },
      { value: 'CUSTOMER_REQUEST', label: 'Customer request' },
      { value: 'OTHER', label: 'Other' },
    ]);
  });

  it('only Other needs free text', () => {
    expect(reasonNeedsText('OTHER')).toBe(true);
    expect(reasonNeedsText('NOT_ON_SITE')).toBe(false);
    expect(reasonNeedsText('CUSTOMER_REQUEST')).toBe(false);
  });
});

describe('backToBackReasonSchema', () => {
  it('accepts a listed reason and drops blank text to null', () => {
    expect(backToBackReasonSchema.parse({ reason: 'NOT_ON_SITE' })).toEqual({ reason: 'NOT_ON_SITE', reasonText: null });
    expect(backToBackReasonSchema.parse({ reason: 'CUSTOMER_REQUEST', reasonText: '   ' }))
      .toEqual({ reason: 'CUSTOMER_REQUEST', reasonText: null });
  });

  it('keeps trimmed text', () => {
    expect(backToBackReasonSchema.parse({ reason: 'OTHER', reasonText: '  Car still at car wash ' }))
      .toEqual({ reason: 'OTHER', reasonText: 'Car still at car wash' });
  });

  it('requires text for Other', () => {
    expect(backToBackReasonSchema.safeParse({ reason: 'OTHER' }).success).toBe(false);
    expect(backToBackReasonSchema.safeParse({ reason: 'OTHER', reasonText: '  ' }).success).toBe(false);
  });

  it('rejects unknown codes and over-long text', () => {
    expect(backToBackReasonSchema.safeParse({ reason: 'LATE' }).success).toBe(false);
    expect(backToBackReasonSchema.safeParse({ reason: 'OTHER', reasonText: 'x'.repeat(501) }).success).toBe(false);
  });
});

describe('backToBackReasonLine', () => {
  it('reads the label, with the free text after Other', () => {
    expect(backToBackReasonLine('NOT_ON_SITE', null)).toBe('Replacement vehicle not on site');
    expect(backToBackReasonLine('OTHER', 'Car still at car wash')).toBe('Other: Car still at car wash');
    expect(backToBackReasonLine('OTHER', null)).toBe('Other');
  });
});
