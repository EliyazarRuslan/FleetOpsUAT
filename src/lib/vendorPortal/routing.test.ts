import { describe, expect, it } from 'vitest';
import { approvalProcessFor, DEFAULT_MANAGER_THRESHOLD_SGD } from './routing';

const orig = (subtotal: number, extra: object = {}) =>
  approvalProcessFor({ subtotal, approvedSubtotalOnJob: 0, kind: 'ORIGINAL', ...extra });

describe('approvalProcessFor', () => {
  it('default threshold is 1000', () => {
    expect(DEFAULT_MANAGER_THRESHOLD_SGD).toBe(1000);
  });
  it('original at or under the limit stays GB_QUOTA', () => {
    expect(orig(999.99)).toBe('GB_QUOTA');
    expect(orig(1000)).toBe('GB_QUOTA');
  });
  it('original over the limit goes to manager', () => {
    expect(orig(1000.01)).toBe('GB_QUOTA_MGR');
  });
  it('original ignores approvedSubtotalOnJob', () => {
    expect(orig(500, { approvedSubtotalOnJob: 5000 })).toBe('GB_QUOTA');
  });
  it('supplementary is cumulative', () => {
    const s = (sub: number) =>
      approvalProcessFor({ subtotal: sub, approvedSubtotalOnJob: 900, kind: 'SUPPLEMENTARY' });
    expect(s(100)).toBe('GB_QUOTA');
    expect(s(100.01)).toBe('GB_QUOTA_MGR');
  });
  it('honours a custom threshold', () => {
    expect(orig(500, { threshold: 500 })).toBe('GB_QUOTA');
    expect(orig(500.01, { threshold: 500 })).toBe('GB_QUOTA_MGR');
  });
  it('is robust to float noise near the limit', () => {
    expect(approvalProcessFor({ subtotal: 0.2, approvedSubtotalOnJob: 999.8, kind: 'SUPPLEMENTARY' })).toBe('GB_QUOTA');
    expect(approvalProcessFor({ subtotal: 0.1 + 0.2, approvedSubtotalOnJob: 999.7, kind: 'SUPPLEMENTARY' })).toBe('GB_QUOTA');
    expect(approvalProcessFor({ subtotal: 0.1 + 0.2, approvedSubtotalOnJob: 999.71, kind: 'SUPPLEMENTARY' })).toBe('GB_QUOTA_MGR');
  });
});
