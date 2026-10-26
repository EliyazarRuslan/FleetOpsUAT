import { describe, expect, it } from 'vitest';
import { getVoucherTemplate, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import { warningLightsNoteMissing } from './warningLights';

const on = withDamageBillingFields(getVoucherTemplate('ccr-st-rental-passenger'), true);
const off = getVoucherTemplate('ccr-st-rental-passenger');

describe('warningLightsNoteMissing', () => {
  it('ON without a note blocks; ON with a note, NONE, or unanswered does not', () => {
    expect(warningLightsNoteMissing(on, 'close', { 'close.warningLights': 'ON' })).toBe(true);
    expect(warningLightsNoteMissing(on, 'close', { 'close.warningLights': 'ON', 'close.warningLights.detail': '  ' })).toBe(true);
    expect(warningLightsNoteMissing(on, 'close', { 'close.warningLights': 'ON', 'close.warningLights.detail': 'Engine' })).toBe(false);
    expect(warningLightsNoteMissing(on, 'close', { 'close.warningLights': 'NONE' })).toBe(false);
    expect(warningLightsNoteMissing(on, 'close', {})).toBe(false);
  });

  it('never blocks a section without the question (flag off, open leg)', () => {
    expect(warningLightsNoteMissing(off, 'close', { 'close.warningLights': 'ON' })).toBe(false);
    expect(warningLightsNoteMissing(on, 'open', { 'open.warningLights': 'ON' })).toBe(false);
  });
});
