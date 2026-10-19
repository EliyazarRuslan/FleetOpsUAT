import { describe, expect, it } from 'vitest';
import { buildStaffPricing, toStaffItemDto, toVendorTotals } from './staffDto';

describe('toStaffItemDto', () => {
  it('maps DECIMAL strings and a valid factor', () => {
    expect(toStaffItemDto({
      id: 3, item_type: 'labor', description: 'Labour', quantity: '1.50', unit_price: '80.00', total_price: '120.00',
      markup_factor: '1.30', customer_unit_price: '104.00', customer_total: '156.00', secret: 'x',
    })).toEqual({
      id: 3, itemType: 'labor', description: 'Labour', quantity: 1.5, unitPrice: 80, totalPrice: 120,
      markupFactor: 1.3, customerUnitPrice: 104, customerTotal: 156,
    });
  });
  it('treats customer prices without a valid factor as unset', () => {
    const dto = toStaffItemDto({ id: 1, markup_factor: '1.40', customer_unit_price: 5, customer_total: 5 });
    expect([dto.markupFactor, dto.customerUnitPrice, dto.customerTotal]).toEqual([null, null, null]);
  });
});

describe('buildStaffPricing', () => {
  const vendorTotals = toVendorTotals({ subtotal: '100.00', tax_amount: '9.00', total_amount: '109.00' });
  const base = toStaffItemDto({ id: 1, quantity: 1, unit_price: 100, total_price: 100 });

  it('customer totals + margin once every line is priced', () => {
    const priced = { ...base, markupFactor: 1.5 as const, customerUnitPrice: 150, customerTotal: 150 };
    expect(buildStaffPricing([priced], vendorTotals)).toMatchObject({
      vendorTotals: { subtotal: 100, taxAmount: 9, totalAmount: 109 },
      customerTotals: { subtotal: 150, taxAmount: 13.5, totalAmount: 163.5 },
      margin: { amount: 50, percent: 50 },
    });
  });
  it('null customer totals and margin while a line is unpriced', () => {
    expect(buildStaffPricing([base], vendorTotals)).toMatchObject({ customerTotals: null, margin: null });
  });
});
