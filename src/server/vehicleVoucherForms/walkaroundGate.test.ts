import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREOPEN_BODYWORK_SECTION } from '@/lib/preopen/types';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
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
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(legs.filter((l) => walkaroundGateApplies(l.template, l.key))).toEqual([]);
  });
});

describe('walkaroundGateApplies — pre-open bodywork', () => {
  const id = (l: (typeof legs)[number]) => `${l.template.id}/${l.key}`;
  const closeLegs = legs.filter((l) => l.key === 'close').map(id);
  const heldLegs = () => legs.filter((l) => walkaroundGateApplies(l.template, l.key)).map(id);

  it('holds the pre-open bodywork leg with pre-open and condition capture on', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(walkaroundGateApplies(PREOPEN_TEMPLATE, PREOPEN_BODYWORK_SECTION)).toBe(true);
  });

  it.each([
    ['pre-open off', '', 'true'],
    ['condition capture off', 'true', ''],
  ])('holds nothing with %s', (_, preopen, condition) => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', preopen);
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', condition);
    expect(walkaroundGateApplies(PREOPEN_TEMPLATE, PREOPEN_BODYWORK_SECTION)).toBe(false);
  });

  it('pre-open on alone (schema absent or not) holds no rental leg: the close-rental check-in stays unheld', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(closeLegs.length).toBeGreaterThan(0);
    expect(heldLegs()).toEqual([]);
  });

  it('damage billing and pre-open both on: the close-rental check-ins and the pre-open bodywork are held', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(heldLegs()).toEqual(closeLegs);
    expect(walkaroundGateApplies(PREOPEN_TEMPLATE, PREOPEN_BODYWORK_SECTION)).toBe(true);
  });

  it('damage billing on alone still holds the pre-open bodywork (its template asks for the set)', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(walkaroundGateApplies(PREOPEN_TEMPLATE, PREOPEN_BODYWORK_SECTION)).toBe(true);
  });

  it('damage billing on and pre-open off: the rental close result is unchanged', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(heldLegs()).toEqual(closeLegs);
  });
});
