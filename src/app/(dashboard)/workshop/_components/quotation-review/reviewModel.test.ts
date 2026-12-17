import { describe, expect, it } from 'vitest';
import type { StaffQuotationItemDto } from '@/lib/vendorPortal/staffDto';
import {
  applyShortcut, factorsOf, isDirty, markupPayload, markupSummary, meterView, priceRows, rejectReasonError, vendorKpis,
} from './reviewModel';

const item = (id: number, itemType: string, qty: number, unit: number, f: 1.3 | 1.5 | null = null): StaffQuotationItemDto => ({
  id, itemType, description: `L${id}`, quantity: qty, unitPrice: unit, totalPrice: qty * unit,
  markupFactor: f, customerUnitPrice: null, customerTotal: null,
});

describe('threshold meter', () => {
  it('labels and fills against the threshold, capping the bar when over', () => {
    const m = meterView({ kind: 'ORIGINAL', approvedSubtotalOnJob: 0, thisSubtotal: 1240, basis: 1240, threshold: 1000, processKey: 'GB_QUOTA_MGR', approver: 'Manager' });
    expect(m).toMatchObject({ label: 'SGD 1,240 of SGD 1,000 → Manager approval', percent: 100, over: true, basisNote: null });
    const c = meterView({ kind: 'ORIGINAL', approvedSubtotalOnJob: 0, thisSubtotal: 640.5, basis: 640.5, threshold: 1000, processKey: 'GB_QUOTA', approver: 'CCE' });
    expect(c).toMatchObject({ label: 'SGD 640.50 of SGD 1,000 → CCE approval', percent: 64, over: false });
  });

  it('explains the cumulative basis for a supplementary', () => {
    const m = meterView({ kind: 'SUPPLEMENTARY', approvedSubtotalOnJob: 800, thisSubtotal: 300, basis: 1100, threshold: 1000, processKey: 'GB_QUOTA_MGR', approver: 'Manager' });
    expect(m.basisNote).toBe('Cumulative: SGD 800 approved + SGD 300 this quote');
    expect(m.label).toBe('SGD 1,100 of SGD 1,000 → Manager approval');
  });
});

it('formats vendor KPIs', () => {
  expect(vendorKpis({ quotes: 12, approvalRate: 0.833, medianHoursToSubmit: 3.25, medianHoursToReadyReturn: null }).map((k) => k.value))
    .toEqual(['12', '83%', '3.3 h', '—']);
});

describe('markup', () => {
  const items = [item(1, 'material', 2, 100), item(2, 'labor', 1, 80, 1.5), item(3, 'service', 1, 50)];

  it('shortcuts set only their line types, per line', () => {
    const parts = applyShortcut(items, factorsOf(items), 'parts');
    expect(parts).toEqual({ 1: 1.5, 2: 1.5, 3: null });
    expect(applyShortcut(items, parts, 'labour')).toEqual({ 1: 1.5, 2: 1.3, 3: null });
  });

  it('prices lines live and totals only once every line has a factor', () => {
    const rows = priceRows(items, { 1: 1.5, 2: 1.3, 3: null });
    expect(rows.map((r) => r.customerTotal)).toEqual([300, 104, null]);
    expect(markupSummary(rows, 330).customer).toBeNull();
    const all = priceRows(items, { 1: 1.5, 2: 1.3, 3: 1.3 });
    const { customer, margin } = markupSummary(all, 330);
    expect(customer).toEqual({ subtotal: 469, taxAmount: 42.21, totalAmount: 511.21 });
    expect(margin).toEqual({ amount: 139, percent: 42.1 });
  });

  it('tracks dirtiness and builds the PATCH body from set lines', () => {
    const saved = factorsOf(items);
    expect(isDirty(saved, saved)).toBe(false);
    expect(isDirty(saved, { ...saved, 1: 1.3 })).toBe(true);
    expect(markupPayload({ 1: 1.5, 2: 1.3, 3: null })).toEqual({ lines: [{ itemId: 1, factor: 1.5 }, { itemId: 2, factor: 1.3 }] });
  });
});

it('requires a reject reason of at least 5 characters', () => {
  expect(rejectReasonError(' abc ')).toMatch(/at least 5/);
  expect(rejectReasonError('Too high')).toBeNull();
});
