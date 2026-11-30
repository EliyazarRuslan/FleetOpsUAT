import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { issuesAfterSign } from './stageIssueRules';

describe('issuesAfterSign', () => {
  const breakdown = getVoucherTemplate('service-breakdown');
  const exchange = getVoucherTemplate('exchange-passenger');

  it('waits for Acknowledged by after Done by on the Service Breakdown Form', () => {
    expect(issuesAfterSign(breakdown, ['breakdown-staff'], 'signoff')).toBe(false);
    expect(issuesAfterSign(breakdown, ['breakdown-staff', 'breakdown-customer'], 'signoff')).toBe(true);
  });

  it('issues straight away when the signature completes its stage (exchange, one slot per stage)', () => {
    expect(issuesAfterSign(exchange, ['cust-in-customer'], 'cust-in')).toBe(true);
  });

  it('without a template it issues as before', () => {
    expect(issuesAfterSign(null, ['x'], 's')).toBe(true);
  });
});
