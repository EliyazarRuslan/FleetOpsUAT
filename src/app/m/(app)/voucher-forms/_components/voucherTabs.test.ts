import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import { defaultTabKey, tabOfSection, tabProgress, voucherTabs } from './voucherTabs';

const signed = (...slotKeys: string[]) => slotKeys.map((slotKey) => ({ slotKey }) as VoucherSignature);

describe('voucherTabs', () => {
  const exchange = getVoucherTemplate('exchange-passenger');

  it('an exchange has one tab per vehicle, each holding that vehicle’s two stages', () => {
    expect(voucherTabs(exchange)).toEqual([
      { key: 'cust-in', eyebrow: 'Form 1', label: 'Customer vehicle', sectionKeys: ['cust-in', 'cust-out'] },
      { key: 'repl-out', eyebrow: 'Form 2', label: 'Replacement vehicle', sectionKeys: ['repl-out', 'repl-in'] },
    ]);
  });

  it('a rental has no tabs', () => {
    expect(voucherTabs(getVoucherTemplate('rental-st-passenger'))).toEqual([]);
    expect(voucherTabs(getVoucherTemplate('rental-lt-commercial'))).toEqual([]);
  });

  it('Details belongs to no tab, so it shows under either', () => {
    const tabs = voucherTabs(exchange);
    expect(tabOfSection(tabs, 'details')).toBeNull();
    expect(tabOfSection(tabs, 'cust-out')).toBe('cust-in');
    expect(tabOfSection(tabs, 'repl-in')).toBe('repl-out');
  });

  it('counts signed stages per tab', () => {
    const [customer, replacement] = voucherTabs(exchange);
    const signatures = signed('cust-in-customer', 'repl-out-customer', 'repl-in-customer');
    expect(tabProgress(exchange, customer, signatures)).toEqual({ signed: 1, total: 2 });
    expect(tabProgress(exchange, replacement, signatures)).toEqual({ signed: 2, total: 2 });
  });

  it('opens on the first tab with a stage still to sign', () => {
    const tabs = voucherTabs(exchange);
    expect(defaultTabKey(exchange, tabs, [])).toBe('cust-in');
    expect(defaultTabKey(exchange, tabs, signed('cust-in-customer', 'cust-out-customer'))).toBe('repl-out');
    expect(defaultTabKey(exchange, tabs, signed('cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer'))).toBe('cust-in');
    expect(defaultTabKey(exchange, [], [])).toBeNull();
  });
});
