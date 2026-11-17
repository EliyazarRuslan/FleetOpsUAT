import { describe, expect, it } from 'vitest';
import { getVoucherTemplate, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import { activationFill, fillableStage, stageFillFor, stampedEdit, withEditStamp } from './stageAutofill';

// 01:30 UTC = 09:30 Singapore; 06:05 UTC = 14:05 Singapore.
const MORNING = new Date('2026-11-17T01:30:00Z');
const AFTERNOON = new Date('2026-11-20T06:05:00Z');
const sig = (slotKey: string): VoucherSignature => ({ slotKey, name: 'Tan', url: `/uploads/${slotKey}.png`, signedAt: '2026-11-17T02:00:00Z' });
const NONE: ReadonlySet<string> = new Set();
const lt = getVoucherTemplate('rental-lt-commercial');
const st = getVoucherTemplate('rental-st-passenger');
const exchange = getVoucherTemplate('exchange-passenger');

const OPEN = {
  'open.date': '2026-11-17', 'open.time': '09:30',
  'open.remoteKeySet': 'Qty 2', 'open.floorMats': 'Missing', 'open.floorMats.detail': 'rear left',
  'open.spareTyre': 'Yes', 'open.fsens': 'Faulty', 'open.ack': true, 'open.staff': 'Tan', 'open.remarks': 'Scratch',
};

describe('B — Close starts from Open (rental)', () => {
  it('copies Open’s answers into Close once Open is signed, flagged answers with their detail included', () => {
    const fill = activationFill(lt, [sig('open-hirer')], NONE, OPEN, AFTERNOON)!;
    expect(fill.sectionKey).toBe('close');
    expect(fill.copied).toBe(true);
    expect(fill.values).toMatchObject({
      'close.remoteKeySet': 'Qty 2', 'close.floorMats': 'Missing', 'close.floorMats.detail': 'rear left',
      'close.spareTyre': 'Yes', 'close.fsens': 'Faulty',
    });
  });

  it('never copies date, time, the acknowledgement, the staff name, remarks or the warning-lights question', () => {
    const billing = withDamageBillingFields(st, true);
    const fill = activationFill(billing, [sig('open-hirer')], NONE, { ...OPEN, 'open.warningLights': 'ON' }, AFTERNOON)!;
    for (const key of ['close.ack', 'close.staff', 'close.remarks', 'close.warningLights', 'close.warningLights.detail']) {
      expect(fill.values, key).not.toHaveProperty(key);
    }
    expect(fill.values['close.date']).toBe('2026-11-20'); // the clock, not Open's date
    expect(fill.values['close.time']).toBe('14:05');
  });

  it('keeps every answer the CCR already gave on Close, detail included', () => {
    const fill = activationFill(lt, [sig('open-hirer')], NONE, {
      ...OPEN, 'close.remoteKeySet': 'Qty 1', 'close.floorMats': 'Missing', 'close.floorMats.detail': 'both rear',
    }, AFTERNOON)!;
    expect(fill.values).not.toHaveProperty('close.remoteKeySet');
    expect(fill.values).not.toHaveProperty('close.floorMats');
    expect(fill.values).not.toHaveProperty('close.floorMats.detail');
    expect(fill.values['close.spareTyre']).toBe('Yes');
  });

  it('copies nothing Open left blank', () => {
    const fill = activationFill(lt, [sig('open-hirer')], NONE, { 'open.remoteKeySet': 'Qty 1' }, AFTERNOON)!;
    expect(Object.keys(fill.values).filter((k) => !/\.(date|time)$/.test(k))).toEqual(['close.remoteKeySet']);
  });

  it('copies nothing while Open is unsigned', () => {
    const fill = activationFill(lt, [], NONE, { ...OPEN, 'open.date': '', 'open.time': '' }, AFTERNOON)!;
    expect(fill.sectionKey).toBe('open');
    expect(fill.copied).toBe(false);
    expect(Object.keys(fill.values).some((k) => k.startsWith('close.'))).toBe(false);
  });

  it('reports copied=false when every Close row was already answered', () => {
    const answered = Object.fromEntries(Object.entries(OPEN).map(([k, v]) => [k.replace(/^open\./, 'close.'), v]));
    const fill = activationFill(lt, [sig('open-hirer')], NONE, { ...OPEN, ...answered, 'close.date': '', 'close.time': '' }, AFTERNOON)!;
    expect(fill.copied).toBe(false);
  });

  it('never writes to a locked stage, and has nothing to do once every stage is signed', () => {
    expect(activationFill(lt, [sig('open-hirer')], new Set(['open', 'close']), OPEN, AFTERNOON)).toBeNull();
    expect(activationFill(lt, [sig('open-hirer'), sig('close-hirer')], NONE, OPEN, AFTERNOON)).toBeNull();
  });

  it('exchange stages never copy from each other and are not stamped on activation', () => {
    expect(activationFill(exchange, [sig('cust-in-customer'), sig('repl-out-customer')], NONE, {
      'cust-in.items': 'Bag', 'cust-in.remarks': 'x', 'repl-out.cashcard': 'Yes',
    }, AFTERNOON)).toBeNull();
  });
});

describe('C — date and time filled in (injected clock)', () => {
  it('Open (the active stage) gets the clock when its date and time are blank; Close stays blank', () => {
    const fill = activationFill(lt, [], NONE, {}, MORNING)!;
    expect(fill.values).toEqual({ 'open.date': '2026-11-17', 'open.time': '09:30' });
  });

  it('after Open is signed, Close gets the then-current date and time', () => {
    const fill = activationFill(lt, [sig('open-hirer')], NONE, OPEN, AFTERNOON)!;
    expect(fill.values).toMatchObject({ 'close.date': '2026-11-20', 'close.time': '14:05' });
  });

  it('never overwrites a date or time the CCR typed', () => {
    const fill = activationFill(lt, [sig('open-hirer')], NONE, { ...OPEN, 'close.date': '2026-11-19' }, AFTERNOON)!;
    expect(fill.values).not.toHaveProperty('close.date');
    expect(fill.values['close.time']).toBe('14:05');
  });

  it('reopening a voucher does not move an already-filled time', () => {
    expect(activationFill(lt, [], NONE, { 'open.date': '2026-11-17', 'open.time': '09:30' }, AFTERNOON)).toBeNull();
  });
});

describe('C — exchange: a stage is stamped the first time the CCR edits it', () => {
  it('an edit to a stage fills that stage’s blank date and time, and no other stage’s', () => {
    expect(withEditStamp(exchange, NONE, {}, { 'cust-out.items': 'Bag' }, AFTERNOON)).toEqual({
      'cust-out.items': 'Bag', 'cust-out.date': '2026-11-20', 'cust-out.time': '14:05',
    });
  });

  it('a later edit does not move the stamp', () => {
    const data = { 'cust-out.date': '2026-11-17', 'cust-out.time': '09:30' };
    expect(withEditStamp(exchange, NONE, data, { 'cust-out.remarks': 'x' }, AFTERNOON)).toEqual({ 'cust-out.remarks': 'x' });
  });

  it('leaves alone: an edit of the date or time itself, details, a locked stage, and rental templates', () => {
    expect(withEditStamp(exchange, NONE, {}, { 'cust-in.date': '2026-11-01' }, AFTERNOON)).toEqual({ 'cust-in.date': '2026-11-01' });
    expect(withEditStamp(exchange, NONE, {}, { 'details.address': 'x' }, AFTERNOON)).toEqual({ 'details.address': 'x' });
    expect(withEditStamp(exchange, new Set(['repl-in']), {}, { 'repl-in.items': 'x' }, AFTERNOON)).toEqual({ 'repl-in.items': 'x' });
    expect(withEditStamp(lt, NONE, {}, { 'close.remarks': 'x' }, AFTERNOON)).toEqual({ 'close.remarks': 'x' });
  });

  it('never mutates the patch it is given', () => {
    const patch = Object.freeze({ 'cust-in.items': 'Bag' });
    expect(withEditStamp(exchange, NONE, {}, patch, AFTERNOON)).not.toBe(patch);
  });
});

describe('the editor’s context (fillableStage / stageFillFor / stampedEdit)', () => {
  const ctx = (over: Partial<Parameters<typeof fillableStage>[0] & object> = {}) => ({
    template: lt, signatures: [sig('open-hirer')], signedLegs: new Set(['details', 'open']), now: () => AFTERNOON, ...over,
  });

  it('names the active unsigned rental stage only while the draft is editable', () => {
    expect(fillableStage(ctx(), true)).toBe('close');
    expect(fillableStage(ctx(), false)).toBeNull();
    expect(fillableStage(ctx({ signedLegs: new Set(['open', 'close']) }), true)).toBeNull();
    expect(fillableStage(ctx({ template: exchange, signatures: [] }), true)).toBeNull();
    expect(fillableStage(undefined, true)).toBeNull();
    expect(fillableStage(ctx({ template: null }), true)).toBeNull();
  });

  it('fills with the injected clock, and does nothing without a template', () => {
    expect(stageFillFor(ctx(), OPEN)?.values).toMatchObject({ 'close.time': '14:05', 'close.remoteKeySet': 'Qty 2' });
    expect(stageFillFor(undefined, OPEN)).toBeNull();
    expect(stampedEdit(ctx({ template: exchange, signatures: [], signedLegs: NONE }), {}, { 'repl-in.items': 'x' })).toEqual({
      'repl-in.items': 'x', 'repl-in.date': '2026-11-20', 'repl-in.time': '14:05',
    });
    expect(stampedEdit(undefined, {}, { 'repl-in.items': 'x' })).toEqual({ 'repl-in.items': 'x' });
  });
});
