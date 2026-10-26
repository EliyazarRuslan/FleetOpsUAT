import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import { voucherFieldGate, WARNING_LIGHTS_GATE_REASON } from './damageBillingGate';
import { sectionAnchorId } from './voucherLegs';

afterEach(() => vi.unstubAllEnvs());
const template = withDamageBillingFields(getVoucherTemplate('ccr-lt-rental-commercial'), true);

describe('voucherFieldGate', () => {
  it('holds the close leg while warning lights are ON without a note, pointing at the section', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    expect(voucherFieldGate(template, 'close', { 'close.warningLights': 'ON' })).toEqual({
      ready: false, reason: WARNING_LIGHTS_GATE_REASON, markId: null, targetId: sectionAnchorId('close'), progress: { filled: 0, total: 1 },
    });
    expect(voucherFieldGate(template, 'close', { 'close.warningLights': 'ON', 'close.warningLights.detail': 'ABS' })).toBeUndefined();
    expect(voucherFieldGate(template, 'close', { 'close.warningLights': 'NONE' })).toBeUndefined();
  });

  it('flag off: never holds anything', () => {
    expect(voucherFieldGate(template, 'close', { 'close.warningLights': 'ON' })).toBeUndefined();
  });
});
