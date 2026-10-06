import { describe, expect, it } from 'vitest';
import { DETAIL_REASON_MESSAGE, detailReasonMissing } from './claimValidation';
import { EMPTY_FORM } from './formDefaults';

describe('detailReasonMissing', () => {
  it('is false for a single detail, with or without a reason', () => {
    expect(detailReasonMissing(EMPTY_FORM)).toBe(false);
    expect(detailReasonMissing({ ...EMPTY_FORM, numberOfDetail: '1', detailReason: 'x' })).toBe(false);
  });

  it('is true above 1 when the reason is blank or whitespace', () => {
    expect(detailReasonMissing({ ...EMPTY_FORM, numberOfDetail: '2' })).toBe(true);
    expect(detailReasonMissing({ ...EMPTY_FORM, numberOfDetail: '3', detailReason: '   ' })).toBe(true);
  });

  it('is false above 1 once a reason is given', () => {
    expect(detailReasonMissing({ ...EMPTY_FORM, numberOfDetail: '3', detailReason: '3 sub jobs done' })).toBe(false);
  });

  it('treats an unparseable count as 1', () => {
    expect(detailReasonMissing({ ...EMPTY_FORM, numberOfDetail: '' })).toBe(false);
  });

  it('names the rule in the submit message', () => {
    expect(DETAIL_REASON_MESSAGE).toMatch(/No\. of Detail is above 1/);
  });
});
