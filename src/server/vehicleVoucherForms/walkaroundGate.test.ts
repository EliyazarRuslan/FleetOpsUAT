import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate, VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import { walkaroundGateApplies } from './walkaroundGate';

afterEach(() => vi.unstubAllEnvs());

const legs = VOUCHER_TEMPLATES.flatMap((t) =>
  t.sections.filter((s) => s.condition).map((s) => ({ template: t, key: s.key, role: s.condition!.role })));

describe('walkaroundGateApplies', () => {
  it('holds only a check-in compared with an earlier stage — a customer car arriving and every check-out stay unheld', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(legs.some((l) => l.key === 'cust-in' && l.role === 'CHECK_IN')).toBe(true);
    // The walk-around set is held on rental `close` only; the exchange replacement return (repl-in) is not.
    for (const leg of legs) {
      expect([leg.template.id, leg.key, walkaroundGateApplies(leg.template, leg.key)])
        .toEqual([leg.template.id, leg.key, leg.key === 'close']);
    }
  });

  it('signing repl-in on an exchange is allowed without photos; close on a rental is held', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(walkaroundGateApplies(getVoucherTemplate('exchange-passenger'), 'repl-in')).toBe(false);
    expect(walkaroundGateApplies(getVoucherTemplate('rental-st-passenger'), 'close')).toBe(true);
  });

  it('holds nothing while damage billing is off', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(legs.filter((l) => walkaroundGateApplies(l.template, l.key))).toEqual([]);
  });
});
