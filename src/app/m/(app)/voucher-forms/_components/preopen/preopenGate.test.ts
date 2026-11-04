import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { getVoucherTemplate, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';
import { voucherFieldGate } from '../damageBillingGate';
import { sectionAnchorId } from '../voucherLegs';
import { PREOPEN_INCOMPLETE_ANSWERS_REASON, preopenFieldGate, preopenIssueHold } from './preopenGate';

afterEach(() => vi.unstubAllEnvs());

const NOW = new Date('2026-11-05T00:00:00Z');
const WHEELS = ['FL', 'FR', 'RL', 'RR'] as const;

/** Every select in interior / kit / electrical answered with its first (OK-ish) option. */
function answeredSelects(): VoucherFormData {
  return Object.fromEntries(
    PREOPEN_TEMPLATE.sections
      .filter((s) => ['interior', 'kit', 'electrical'].includes(s.key))
      .flatMap((s) => s.fields.filter((f) => f.kind === 'select' || f.kind === 'selectDetail').map((f) => [`${s.key}.${f.key}`, f.options![0]])),
  );
}

function completeData(): VoucherFormData {
  const tyres = Object.fromEntries(WHEELS.flatMap((w) => [[`tyres.dot${w}`, '2423'], [`tyres.tread${w}`, '6.5']]));
  return { ...tyres, ...answeredSelects() };
}

const without = (data: VoucherFormData, key: string): VoucherFormData =>
  Object.fromEntries(Object.entries(data).filter(([k]) => k !== key));

const gate = (data: VoucherFormData, sectionKey = 'bodywork') => preopenFieldGate(PREOPEN_TEMPLATE, sectionKey, data, NOW);

describe('preopenFieldGate — complete and out of scope', () => {
  it('returns undefined when every answer is complete', () => {
    expect(gate(completeData())).toBeUndefined();
  });

  it('leaves the spare tyre and sidewall chips optional', () => {
    const data = completeData();
    expect(data['tyres.dotSP']).toBeUndefined();
    expect(data['tyres.sidewallFL']).toBeUndefined();
    expect(gate(data)).toBeUndefined();
  });

  it('returns undefined for every non-pre-open template', () => {
    const ccr = getVoucherTemplate('ccr-lt-rental-commercial');
    expect(preopenFieldGate(ccr, 'bodywork', {}, NOW)).toBeUndefined();
    expect(preopenFieldGate(ccr, 'close', {}, NOW)).toBeUndefined();
  });

  it('holds only the signed section (bodywork)', () => {
    expect(gate({}, 'tyres')).toBeUndefined();
    expect(gate({}, 'electrical')).toBeUndefined();
  });
});

describe('preopenFieldGate — tyres first', () => {
  it('names the first road wheel with a blank DOT and points at the tyres section', () => {
    const g = gate({});
    expect(g).toMatchObject({
      ready: false,
      reason: 'Front left tyre: enter DOT week/year (WWYY)',
      markId: null,
      targetId: sectionAnchorId('tyres'),
    });
  });

  it('rejects an invalid or future DOT', () => {
    expect(gate({ ...completeData(), 'tyres.dotRL': '5523' })?.reason).toBe('Rear left tyre: enter DOT week/year (WWYY)');
    expect(gate({ ...completeData(), 'tyres.dotFR': '24' })?.reason).toBe('Front right tyre: enter DOT week/year (WWYY)');
    expect(gate({ ...completeData(), 'tyres.dotRR': '0130' })?.reason).toBe('Rear right tyre: enter DOT week/year (WWYY)');
  });

  it('accepts a numeric DOT value', () => {
    expect(gate({ ...completeData(), 'tyres.dotFL': 2423 })).toBeUndefined();
  });

  it('rejects a blank, non-numeric or out-of-range tread', () => {
    const reason = 'Front left tyre: enter tread depth in mm (0–20)';
    expect(gate({ ...completeData(), 'tyres.treadFL': '' })?.reason).toBe(reason);
    expect(gate({ ...completeData(), 'tyres.treadFL': 'abc' })?.reason).toBe(reason);
    expect(gate({ ...completeData(), 'tyres.treadFL': '20.5' })?.reason).toBe(reason);
    expect(gate({ ...completeData(), 'tyres.treadFL': -1 })?.reason).toBe(reason);
    expect(gate({ ...completeData(), 'tyres.treadFL': 0 })).toBeUndefined();
    expect(gate({ ...completeData(), 'tyres.treadFL': '20' })).toBeUndefined();
  });

  it('a tyre problem outranks a missing warning-lights detail', () => {
    const data = { ...completeData(), 'tyres.dotFL': '', 'electrical.warningLights': 'ON' };
    expect(gate(data)?.targetId).toBe(sectionAnchorId('tyres'));
  });
});

describe('preopenFieldGate — electrical details', () => {
  it('asks which warning lights are on', () => {
    const g = gate({ ...completeData(), 'electrical.warningLights': 'ON' });
    expect(g).toMatchObject({ ready: false, reason: 'Say which warning lights are on', targetId: sectionAnchorId('electrical') });
    expect(gate({ ...completeData(), 'electrical.warningLights': 'ON', 'electrical.warningLights.detail': '  ' })?.reason).toBe('Say which warning lights are on');
    expect(gate({ ...completeData(), 'electrical.warningLights': 'ON', 'electrical.warningLights.detail': 'ABS' })).toBeUndefined();
  });

  it('asks where the fluid leak is, then about the engine noise', () => {
    const data = { ...completeData(), 'electrical.fluidLeak': 'SEEN', 'electrical.engineNoise': 'SEEN' };
    expect(gate(data)).toMatchObject({ reason: 'Say where the fluid leak is', targetId: sectionAnchorId('electrical') });
    expect(gate({ ...data, 'electrical.fluidLeak.detail': 'Under the engine' })?.reason).toBe('Describe the unusual engine noise');
    expect(gate({ ...data, 'electrical.fluidLeak.detail': 'Under', 'electrical.engineNoise.detail': 'Knock' })).toBeUndefined();
  });

  it('warning lights come before the observations', () => {
    const data = { ...completeData(), 'electrical.warningLights': 'ON', 'electrical.fluidLeak': 'SEEN' };
    expect(gate(data)?.reason).toBe('Say which warning lights are on');
  });
});

describe('preopenFieldGate — blank selects last', () => {
  it('points at the first section with a blank select', () => {
    const data = without(completeData(), 'kit.jack');
    expect(gate(data)).toMatchObject({ reason: PREOPEN_INCOMPLETE_ANSWERS_REASON, targetId: sectionAnchorId('kit') });
    expect(gate(without(data, 'interior.seats'))?.targetId).toBe(sectionAnchorId('interior'));
  });

  it('a blank warning-lights answer is a blank select', () => {
    const data = without(completeData(), 'electrical.warningLights');
    expect(gate(data)).toMatchObject({ reason: 'Answer every check in Interior / Kit / Electrical', targetId: sectionAnchorId('electrical') });
  });

  it('counts progress over every required answer', () => {
    const all = gate({});
    expect(all?.progress.filled).toBe(0);
    expect(all?.progress.total).toBe(8 + 17);
    expect(gate(without(completeData(), 'kit.jack'))?.progress).toEqual({ filled: 24, total: 25 });
    const withDetail = gate({ ...completeData(), 'electrical.warningLights': 'ON' });
    expect(withDetail?.progress).toEqual({ filled: 25, total: 26 });
  });
});

describe('preopenIssueHold (Issue is gated too)', () => {
  it('holds Issue with the same reason until the answers are complete', () => {
    expect(preopenIssueHold(PREOPEN_TEMPLATE, {}, NOW)).toBe('Front left tyre: enter DOT week/year (WWYY)');
    expect(preopenIssueHold(PREOPEN_TEMPLATE, completeData(), NOW)).toBeNull();
  });

  it('never holds another template', () => {
    expect(preopenIssueHold(getVoucherTemplate('ccr-lt-rental-commercial'), {}, NOW)).toBeNull();
  });
});

describe('voucherFieldGate delegation', () => {
  it('delegates the pre-open template to preopenFieldGate, whatever the damage-billing flag', () => {
    expect(voucherFieldGate(PREOPEN_TEMPLATE, 'bodywork', {}, NOW)?.reason).toBe('Front left tyre: enter DOT week/year (WWYY)');
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    expect(voucherFieldGate(PREOPEN_TEMPLATE, 'bodywork', completeData(), NOW)).toBeUndefined();
    expect(voucherFieldGate(PREOPEN_TEMPLATE, 'electrical', { 'electrical.warningLights': 'ON' }, NOW)).toBeUndefined();
  });

  it('leaves the damage-billing branch unchanged for other templates', () => {
    const ccr = withDamageBillingFields(getVoucherTemplate('ccr-lt-rental-commercial'), true);
    expect(voucherFieldGate(ccr, 'close', { 'close.warningLights': 'ON' })).toBeUndefined();
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
    expect(voucherFieldGate(ccr, 'close', { 'close.warningLights': 'ON' })?.ready).toBe(false);
  });
});
