import { describe, expect, it } from 'vitest';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { ConditionsSection, LocalDraft } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import type { VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { chipSummary, jobConditionView, type JobConditionInput } from './jobConditionView';
import { jobFactsOf } from './jobFacts';

const VOUCHER: JobVoucherRef = { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'DRAFT' };
const TEMPLATE = getVoucherTemplate('exchange-passenger');

const card = (over: Partial<DetailingCard> = {}): DetailingCard =>
  ({ id: '77', vehicleNumber: 'SNB1234A', vehicleType: 'Sedan', replacementVehicle: null, replacementDecision: null, status: 'IN_PROGRESS', isOpenRental: false, workshopPairs: [], ...over }) as unknown as DetailingCard;

const section = (sectionKey: string, over: Partial<ConditionsSection> = {}): ConditionsSection =>
  ({ sectionKey, role: 'CHECK_IN', locked: false, condition: null, baseline: null, ...over });

const data = (over: Partial<VoucherConditions> = {}): VoucherConditions => ({
  enabled: true, loading: false, error: false, conditions: new Map(), prefill: new Map(), drafts: new Map(), confirms: new Map(), ...over,
});

function view(over: Partial<JobConditionInput> = {}) {
  const c = over.card ?? card();
  return jobConditionView({ card: c, facts: jobFactsOf(c), voucher: null, template: null, data: data(), viewerOnly: false, chosenKey: null, ...over });
}
const withVoucher = (over: Partial<JobConditionInput> = {}) => view({ voucher: VOUCHER, template: TEMPLATE, ...over });

describe('jobConditionView', () => {
  it('before a voucher: the job’s stages, the stage for now selected, No new damage offered', () => {
    const v = view();
    expect(v.stages.map((s) => s.sectionKey)).toEqual(['cust-in', 'cust-out']);
    expect(v.stage?.sectionKey).toBe('cust-in');
    expect(v).toMatchObject({ readOnly: false, showButton: true, offersNoNewDamage: true, spec: null });
  });

  it('the tapped chip wins over the stage for now', () => {
    expect(view({ chosenKey: 'cust-out' }).stage?.sectionKey).toBe('cust-out');
    expect(view({ chosenKey: 'nonsense' }).stage?.sectionKey).toBe('cust-in');
  });

  it('with a voucher: the stage’s condition block and plate come from its form and data', () => {
    const v = withVoucher({ data: data({ conditions: new Map([['cust-in', section('cust-in')]]) }) });
    expect(v.spec).toMatchObject({ role: 'CHECK_IN' });
    expect(v.plate).toBe('SNB1234A');
    expect(v.offersNoNewDamage).toBe(true);
  });

  it('a replacement stage shows the replacement’s plate', () => {
    const c = card({ replacementVehicle: 'SMC3685J', replacementDecision: 'NEEDED' });
    expect(withVoucher({ card: c, chosenKey: 'repl-out' }).plate).toBe('SMC3685J');
  });

  it('No new damage is offered only for an editable stage with nothing on it', () => {
    const recorded = section('cust-in', { condition: { id: 'c1', marks: [] } as never });
    const draft = { savedAt: 1, payload: { id: 'd1', marks: [] } } as unknown as LocalDraft;
    const offers = (d: Partial<VoucherConditions>) => withVoucher({ data: data(d) }).offersNoNewDamage;
    expect(offers({ conditions: new Map([['cust-in', recorded]]) })).toBe(false);
    expect(offers({ conditions: new Map([['cust-in', section('cust-in')]]), drafts: new Map([['cust-in', draft]]) })).toBe(false);
    expect(offers({ conditions: new Map([['cust-in', section('cust-in')]]), loading: true })).toBe(false);
    // Nothing known about the stage (the conditions could not be loaded).
    expect(offers({ error: true })).toBe(false);
  });

  it('read-only for a viewer, an issued voucher and a signed stage — and never offers No new damage then', () => {
    expect(withVoucher({ viewerOnly: true })).toMatchObject({ readOnly: true, showButton: true, offersNoNewDamage: false });
    expect(withVoucher({ voucher: { ...VOUCHER, status: 'SIGNED' } })).toMatchObject({ readOnly: true, offersNoNewDamage: false });
    const signed = data({ conditions: new Map([['cust-in', section('cust-in', { locked: true })]]) });
    expect(withVoucher({ data: signed })).toMatchObject({ readOnly: true, offersNoNewDamage: false });
  });

  it('a viewer is never offered a button that would start a voucher', () => {
    expect(view({ viewerOnly: true })).toMatchObject({ showButton: false, offersNoNewDamage: false });
  });
});

describe('chipSummary', () => {
  it('reads the stage from the block’s data, and says Could not check when it could not be loaded', () => {
    expect(chipSummary(data(), 'cust-in').line).toBe('Not recorded');
    expect(chipSummary(data({ error: true }), 'cust-in')).toEqual({ state: 'unknown', line: 'Could not check' });
  });
});
