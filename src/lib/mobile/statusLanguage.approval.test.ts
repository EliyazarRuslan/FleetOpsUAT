import { describe, expect, it } from 'vitest';
import { APPROVAL_STATUS, approvalBucket, approvalWord } from './statusLanguage';

describe('approvalBucket — server approval status', () => {
  it('separates pending, approved and rejected from the server field', () => {
    expect(approvalBucket('SUBMITTED')).toBe('pending');
    expect(approvalBucket('PENDING')).toBe('pending');
    expect(approvalBucket('APPROVED')).toBe('approved');
    expect(approvalBucket('approved')).toBe('approved');
    expect(approvalBucket('BILLED')).toBe('approved');
    expect(approvalBucket('REJECTED')).toBe('rejected');
  });

  it('never promotes an unknown or missing status', () => {
    expect(approvalBucket(null)).toBe('pending');
    expect(approvalBucket(undefined)).toBe('pending');
    expect(approvalBucket('PAID')).toBe('pending');
    expect(approvalBucket('SOMETHING_NEW')).toBe('pending');
  });
});

describe('approvalWord — badge wording', () => {
  it('says submitted money is awaiting approval, not approved or paid', () => {
    const word = approvalWord('SUBMITTED');
    expect(word.label).toBe('Awaiting approval');
    expect(word.label).not.toMatch(/approved|paid/i);
  });

  it('reuses the shared Approved / Rejected words', () => {
    expect(approvalWord('APPROVED')).toBe(APPROVAL_STATUS.approved);
    expect(approvalWord('REJECTED').label).toBe('Rejected');
  });

  it('never says "Paid" for any approval status', () => {
    for (const s of ['SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED', 'BILLED', 'PAID', null]) {
      expect(approvalWord(s).label).not.toMatch(/paid/i);
    }
  });

  it('describes BILLED as approved and billed to the customer', () => {
    expect(approvalWord('BILLED').label).toBe('Approved · billed');
    expect(approvalWord('BILLED').tone).toBe('success');
  });
});
