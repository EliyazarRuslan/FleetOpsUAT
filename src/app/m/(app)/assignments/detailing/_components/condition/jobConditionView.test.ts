import { describe, expect, it } from 'vitest';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { ConditionsSection, LocalDraft } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import type { VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { chipSummary, jobConditionView, stageDrawing, type JobConditionInput } from './jobConditionView';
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
    const rtr = card({ workshopPairs: [{ workshop: 'W', scope: 'Servicing', seq: 1, mine: false, completed: true, photos: [] }, { workshop: 'W', scope: 'Returning of Vehicle', seq: 2, mine: false, photos: [] }] as never });
    expect(view({ card: rtr, chosenKey: 'cust-out' }).stage?.sectionKey).toBe('cust-out');
    expect(view({ card: rtr, chosenKey: 'nonsense' }).stage?.sectionKey).toBe('cust-in');
  });

  it('a return stage is closed until the job is marked RTR (rental: until a Close Rental visit), unless already recorded', () => {
    const before = view({ chosenKey: 'cust-out' });
    expect([...before.closedKeys]).toEqual(['cust-out']);
    expect(before.stage?.sectionKey).toBe('cust-in');
    expect(view({ card: card({ status: 'READY_RETURN' }) }).closedKeys.size).toBe(0);
    const recorded = data({ conditions: new Map([['cust-out', section('cust-out', { condition: { marks: [] } as never })]]) });
    expect(withVoucher({ data: recorded }).closedKeys.size).toBe(0);
    const openOnly = card({ isOpenRental: true, workshopPairs: [{ workshop: '', scope: 'Open Rental', seq: 1, mine: true, photos: [] }] as never });
    expect([...view({ card: openOnly }).closedKeys]).toEqual(['close']);
    const closing = card({ isOpenRental: true, workshopPairs: [{ workshop: '', scope: 'Open Rental', seq: 1, mine: false, completed: true, photos: [] }, { workshop: '', scope: 'Close Rental', seq: 2, mine: true, photos: [] }] as never });
    expect(view({ card: closing }).closedKeys.size).toBe(0);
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

describe('stageDrawing', () => {
  const apiMark = (id: string, status = 'NEW') => ({ id, view: 'LEFT', x: 0.4, y: 0.6, damageType: 'DENT', severity: 'MINOR', note: '', status });
  const prefill = new Map([['cust-in', { sectionKey: 'cust-in', diagramType: 'VAN' }]]) as never;

  it('draws the server condition’s marks on its own diagram', () => {
    const recorded = section('cust-in', { condition: { id: 'c1', diagramType: 'CAR', marks: [apiMark('a'), apiMark('b')] } as never });
    const drawing = stageDrawing(data({ conditions: new Map([['cust-in', recorded]]), prefill }), 'cust-in');
    expect(drawing.diagramType).toBe('CAR');
    expect(drawing.marks.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('else the phone draft’s marks, on the diagram the prefill names', () => {
    const draft = { savedAt: 1, payload: { id: 'd1', marks: [apiMark('x')] } } as unknown as LocalDraft;
    const drawing = stageDrawing(data({ conditions: new Map([['cust-in', section('cust-in')]]), drafts: new Map([['cust-in', draft]]), prefill }), 'cust-in');
    expect(drawing.diagramType).toBe('VAN');
    expect(drawing.marks.map((m) => m.id)).toEqual(['x']);
  });

  it('else the marks carried from the vehicle’s last record, as already there — repaired ones left out', () => {
    const baseline = { id: 'b1', diagramType: 'CAR', marks: [apiMark('old'), apiMark('fixed', 'RESOLVED')] } as never;
    const drawing = stageDrawing(data({ conditions: new Map([['cust-in', section('cust-in', { baseline })]]), prefill }), 'cust-in');
    expect(drawing.marks).toEqual([expect.objectContaining({ id: 'old', status: 'PRE_EXISTING' })]);
  });

  it('has no diagram (nothing is drawn) before anything names the vehicle’s body', () => {
    expect(stageDrawing(data(), 'cust-in')).toEqual({ diagramType: null, marks: [] });
  });
});
