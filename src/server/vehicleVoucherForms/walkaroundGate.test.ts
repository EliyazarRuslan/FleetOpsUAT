import { afterEach, describe, expect, it, vi } from 'vitest';
import { VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import { walkaroundGateApplies } from './walkaroundGate';

afterEach(() => vi.unstubAllEnvs());

const legs = VOUCHER_TEMPLATES.flatMap((t) =>
  t.sections.filter((s) => s.condition).map((s) => ({ template: t, key: s.key, role: s.condition!.role })));

describe('walkaroundGateApplies', () => {
  it('holds only the close-rental check-in — a SWOP hand-back and every check-out stay unheld', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(legs.some((l) => l.key === 'customer-vehicle' && l.role === 'CHECK_IN')).toBe(true);
    for (const leg of legs) {
      expect([leg.template.id, leg.key, walkaroundGateApplies(leg.template, leg.key)])
        .toEqual([leg.template.id, leg.key, leg.key === 'close']);
    }
  });

  it('holds nothing while damage billing is off', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(legs.filter((l) => walkaroundGateApplies(l.template, l.key))).toEqual([]);
  });
});
