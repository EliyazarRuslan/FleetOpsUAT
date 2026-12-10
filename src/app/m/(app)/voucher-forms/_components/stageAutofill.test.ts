import { describe, expect, it } from 'vitest';
import { getVoucherTemplate, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import { activationFill, copyNoteStage, fillableStage, stageFillFor, stampedEdit, withEditStamp, withStageStaff } from './stageAutofill';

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
    expect(fill.values).not.toHaveProperty('close.date'); // neither Open's date nor the clock
    expect(fill.values).not.toHaveProperty('close.time');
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

  it('has nothing to fill when every Close row was already answered, date and time blank or not', () => {
    const answered = Object.fromEntries(Object.entries(OPEN).map(([k, v]) => [k.replace(/^open\./, 'close.'), v]));
    expect(activationFill(lt, [sig('open-hirer')], NONE, { ...OPEN, ...answered, 'close.date': '', 'close.time': '' }, AFTERNOON)).toBeNull();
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

  it('Close is never stamped when it becomes the active stage (Open signed) — only Open’s answers are copied', () => {
    const fill = activationFill(lt, [sig('open-hirer')], NONE, OPEN, AFTERNOON)!;
    expect(Object.keys(fill.values).filter((k) => /^close\.(date|time)$/.test(k))).toEqual([]);
  });

  it('reopening a voucher does not move an already-filled time', () => {
    expect(activationFill(lt, [], NONE, { 'open.date': '2026-11-17', 'open.time': '09:30' }, AFTERNOON)).toBeNull();
  });
});

describe('C — rental Close: stamped the first time the CCR edits it, not at handover', () => {
  it('an edit to Close fills its blank date and time with the clock of that edit', () => {
    expect(withEditStamp(lt, NONE, OPEN, { 'close.remarks': 'x' }, AFTERNOON)).toEqual({
      'close.remarks': 'x', 'close.date': '2026-11-20', 'close.time': '14:05',
    });
  });

  it('ticking the acknowledgement counts as an edit', () => {
    expect(withEditStamp(lt, NONE, OPEN, { 'close.ack': true }, AFTERNOON)).toMatchObject({
      'close.date': '2026-11-20', 'close.time': '14:05',
    });
  });

  it('never overwrites a date or time the CCR typed', () => {
    expect(withEditStamp(lt, NONE, { ...OPEN, 'close.date': '2026-11-19' }, { 'close.remarks': 'x' }, AFTERNOON)).toEqual({
      'close.remarks': 'x', 'close.time': '14:05',
    });
  });

  it('Open (stamped at creation) and a locked Close are left alone', () => {
    expect(withEditStamp(lt, NONE, {}, { 'open.remarks': 'x' }, AFTERNOON)).toEqual({ 'open.remarks': 'x' });
    expect(withEditStamp(lt, new Set(['close']), OPEN, { 'close.remarks': 'x' }, AFTERNOON)).toEqual({ 'close.remarks': 'x' });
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

  it('leaves alone: an edit of the date or time itself, details, and a locked stage', () => {
    expect(withEditStamp(exchange, NONE, {}, { 'cust-in.date': '2026-11-01' }, AFTERNOON)).toEqual({ 'cust-in.date': '2026-11-01' });
    expect(withEditStamp(exchange, NONE, {}, { 'details.address': 'x' }, AFTERNOON)).toEqual({ 'details.address': 'x' });
    expect(withEditStamp(exchange, new Set(['repl-in']), {}, { 'repl-in.items': 'x' }, AFTERNOON)).toEqual({ 'repl-in.items': 'x' });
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
    expect(stageFillFor(ctx({ signatures: [], signedLegs: new Set() }), {})?.values).toEqual({ 'open.date': '2026-11-20', 'open.time': '14:05' });
    expect(stageFillFor(ctx(), OPEN)?.values).toMatchObject({ 'close.remoteKeySet': 'Qty 2' });
    expect(stageFillFor(undefined, OPEN)).toBeNull();
    expect(stampedEdit(ctx({ template: exchange, signatures: [], signedLegs: NONE }), {}, { 'repl-in.items': 'x' })).toEqual({
      'repl-in.items': 'x', 'repl-in.date': '2026-11-20', 'repl-in.time': '14:05',
    });
    expect(stampedEdit(undefined, {}, { 'repl-in.items': 'x' })).toEqual({ 'repl-in.items': 'x' });
  });
});

describe('copyNoteStage — where the "Copied from Open" note shows', () => {
  const ctx = (over: Partial<Parameters<typeof copyNoteStage>[0] & object> = {}) => ({
    template: lt, signatures: [sig('open-hirer')], signedLegs: new Set(['details', 'open']), ...over,
  });

  it('Close, while it is the active unsigned stage of a rental whose Open is signed — on any visit', () => {
    expect(copyNoteStage(ctx(), true)).toBe('close');
  });

  it('nowhere while Open is unsigned, once Close is signed, on an exchange, or when the draft is not editable', () => {
    expect(copyNoteStage(ctx({ signatures: [], signedLegs: new Set() }), true)).toBeNull();
    expect(copyNoteStage(ctx({ signatures: [sig('open-hirer'), sig('close-hirer')], signedLegs: new Set(['open', 'close']) }), true)).toBeNull();
    expect(copyNoteStage(ctx({ template: exchange, signatures: [sig('cust-in-customer')] }), true)).toBeNull();
    expect(copyNoteStage(ctx(), false)).toBeNull();
    expect(copyNoteStage(undefined, true)).toBeNull();
  });

  // Review Focus 5: a one-leg Close copies Open's answers only when it follows a signed Open (server-side, at creation).
  describe('a one-leg Close voucher', () => {
    const close = getVoucherTemplate('rental-lt-close-commercial');
    const closeCtx = { template: close, signatures: [], signedLegs: new Set<string>() };

    it('shows the note when it follows an open voucher', () => {
      expect(copyNoteStage(closeCtx, true, { 'details.openVoucherNo': 'VF-000123' })).toBe('close');
    });

    it('shows no note with no open voucher on record, or no link at all', () => {
      expect(copyNoteStage(closeCtx, true, { 'details.openVoucherNo': 'No open voucher on record' })).toBeNull();
      expect(copyNoteStage(closeCtx, true, {})).toBeNull();
      expect(copyNoteStage(closeCtx, true)).toBeNull();
    });

    it('a one-leg Open never shows it', () => {
      const open = getVoucherTemplate('rental-lt-open-commercial');
      expect(copyNoteStage({ template: open, signatures: [], signedLegs: new Set() }, true, { 'details.openVoucherNo': 'VF-000123' })).toBeNull();
    });
  });
});

describe('§11 — the staff name follows the CCR doing the stage', () => {
  const bala = { me: 'Bala', startedBy: 'Ahmad' };
  const started = { ...OPEN, 'open.staff': 'Ahmad', 'close.staff': 'Ahmad' };

  it('a second CCR editing Close replaces the name the first CCR was prefilled with', () => {
    expect(withStageStaff(lt, new Set(['details', 'open']), started, { 'close.remarks': 'x' }, bala)).toEqual({
      'close.remarks': 'x', 'close.staff': 'Bala',
    });
  });

  it('fills a blank staff name with whoever edits the stage', () => {
    expect(withStageStaff(exchange, NONE, {}, { 'repl-in.items': 'x' }, bala)).toMatchObject({ 'repl-in.staff': 'Bala' });
  });

  it('never touches a signed stage, an untouched stage, or a name someone typed', () => {
    const signed = withStageStaff(lt, new Set(['open']), started, { 'open.remarks': 'x' }, bala);
    expect(signed).toEqual({ 'open.remarks': 'x' });
    const other = withStageStaff(lt, NONE, started, { 'close.remarks': 'x' }, bala);
    expect(other).not.toHaveProperty('open.staff');
    const typed = withStageStaff(lt, NONE, { ...started, 'close.staff': 'Chandra' }, { 'close.remarks': 'x' }, bala);
    expect(typed).toEqual({ 'close.remarks': 'x' });
  });

  it('leaves the name alone when the CCR is editing it, is the one who started, or is unknown', () => {
    expect(withStageStaff(lt, NONE, started, { 'close.staff': 'B' }, bala)).toEqual({ 'close.staff': 'B' });
    expect(withStageStaff(lt, NONE, started, { 'close.remarks': 'x' }, { me: 'Ahmad', startedBy: 'Ahmad' })).toEqual({ 'close.remarks': 'x' });
    expect(withStageStaff(lt, NONE, started, { 'close.remarks': 'x' }, { me: ' ', startedBy: 'Ahmad' })).toEqual({ 'close.remarks': 'x' });
    expect(withStageStaff(lt, NONE, started, { 'close.remarks': 'x' }, undefined)).toEqual({ 'close.remarks': 'x' });
  });

  it('rides on the editor’s edit along with the date and time', () => {
    const ctx = { template: lt, signatures: [sig('open-hirer')], signedLegs: new Set(['details', 'open']), now: () => AFTERNOON, staff: bala };
    expect(stampedEdit(ctx, started, { 'close.ack': true })).toMatchObject({ 'close.ack': true, 'close.staff': 'Bala', 'close.date': '2026-11-20' });
  });
});
