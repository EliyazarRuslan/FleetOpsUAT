import { describe, expect, it } from 'vitest';
import { bucketCount, fmtHours, parseBucket, parsePage, quotationTone } from './jobPresentation';

describe('job presentation', () => {
  it('maps quotation status to a tone', () => {
    expect(quotationTone('AWAITING_VENDOR')).toBe('warning');
    expect(quotationTone('REJECTED')).toBe('warning');
    expect(quotationTone('PENDING')).toBe('info');
    expect(quotationTone('APPROVED')).toBe('success');
    expect(quotationTone('WITHDRAWN')).toBe('neutral');
    expect(quotationTone(null)).toBe('neutral');
  });

  it('formats average approval hours', () => {
    expect(fmtHours(4.24)).toBe('4.2 h');
    expect(fmtHours(null)).toBe('—');
  });

  it('parses URL state defensively', () => {
    expect(parseBucket('PENDING')).toBe('PENDING');
    expect(parseBucket('nope')).toBe('ACTION');
    expect(parseBucket(null)).toBe('ACTION');
    expect(parsePage('3')).toBe(3);
    expect(parsePage('-1')).toBe(1);
    expect(parsePage('2.5')).toBe(1);
  });

  it('takes tab counts from the KPIs, none for History', () => {
    const k = { awaitingQuote: 3, pendingApproval: 2, authorised: 1, avgApprovalHours: null };
    expect(bucketCount('ACTION', k)).toBe(3);
    expect(bucketCount('AUTHORISED', k)).toBe(1);
    expect(bucketCount('HISTORY', k)).toBeNull();
    expect(bucketCount('ACTION', undefined)).toBeNull();
  });
});
