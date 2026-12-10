import { describe, expect, it } from 'vitest';
import type { JobFacts } from './jobVoucher';
import { gateReason, requiredStagesFor, signGate, type GateAction, type SignGateInput } from './signGates';

const job = (over: Partial<JobFacts> = {}): JobFacts => ({
  isOpenRental: false,
  replacementVehicle: null,
  replacementDecision: null,
  status: null,
  visit: null,
  ...over,
});
const withRepl = (over: Partial<JobFacts> = {}) => job({ replacementVehicle: 'SBA1234A', replacementDecision: 'YES', ...over });

type Base = Omit<SignGateInput, 'stageState'>;
const base = (over: Partial<Base> = {}): Base => ({
  kind: 'exchange',
  job: withRepl(),
  replacementKept: false,
  rentalLeg: null,
  ...over,
});
const keys = (a: GateAction, i: Base) => requiredStagesFor(a, i).map((s) => s.sectionKey);

describe('requiredStagesFor', () => {
  it('collected/delivered on exchange need customer-in plus replacement-out', () => {
    expect(keys('collected', base())).toEqual(['cust-in', 'repl-out']);
    expect(keys('delivered', base())).toEqual(['cust-in', 'repl-out']);
  });
  it('without a replacement, collection needs only customer-in', () => {
    expect(keys('collected', base({ job: job() }))).toEqual(['cust-in']);
  });
  it('rental: collected needs close on a close leg, nothing otherwise', () => {
    const r = base({ kind: 'rental', job: job({ isOpenRental: true }) });
    expect(keys('collected', { ...r, rentalLeg: 'close' })).toEqual(['close']);
    expect(keys('collected', { ...r, rentalLeg: 'open' })).toEqual([]);
    expect(keys('collected', r)).toEqual([]);
  });
  it('rental: delivered needs open on an open leg only', () => {
    const r = base({ kind: 'rental', job: job({ isOpenRental: true }) });
    expect(keys('delivered', { ...r, rentalLeg: 'open' })).toEqual(['open']);
    expect(keys('delivered', { ...r, rentalLeg: 'close' })).toEqual([]);
  });
  it('return: exchange needs customer-out and replacement-in; kept drops replacement-in', () => {
    expect(keys('return', base())).toEqual(['cust-out', 'repl-in']);
    expect(keys('return', base({ replacementKept: true }))).toEqual(['cust-out']);
  });
  it('return: rental needs nothing', () => {
    expect(keys('return', base({ kind: 'rental', job: job({ isOpenRental: true }), rentalLeg: 'close' }))).toEqual([]);
  });
  it('submit on exchange needs collection and return stages', () => {
    expect(keys('submit', base())).toEqual(['cust-in', 'repl-out', 'cust-out', 'repl-in']);
    expect(keys('submit', base({ replacementKept: true }))).toEqual(['cust-in', 'repl-out', 'cust-out']);
  });
  it('submit before RTR needs only collection stages', () => {
    expect(keys('submit', base({ job: withRepl({ returnStagesOpen: false }) }))).toEqual(['cust-in', 'repl-out']);
  });
  it('submit on rental needs the leg stage', () => {
    const r = base({ kind: 'rental', job: job({ isOpenRental: true }) });
    expect(keys('submit', { ...r, rentalLeg: 'open' })).toEqual(['open']);
    expect(keys('submit', { ...r, rentalLeg: 'close' })).toEqual(['close']);
    expect(keys('submit', r)).toEqual([]);
  });
  it('rental Open-Close trip: delivered needs only open; submit needs open AND close', () => {
    const visit = { collected: false, delivered: false, returned: false, rentalLeg: 'open' as const, openClose: true };
    const r = base({ kind: 'rental', job: job({ isOpenRental: true, visit }), rentalLeg: 'open' });
    expect(keys('delivered', r)).toEqual(['open']);
    expect(keys('submit', r)).toEqual(['open', 'close']);
    expect(keys('collected', r)).toEqual([]);
    const state = { open: 'signed', close: 'unsigned' } as const;
    expect(signGate('delivered', { ...r, stageState: state }).missing).toEqual([]);
    expect(signGate('submit', { ...r, stageState: state }).missing).toEqual([{ sectionKey: 'close', label: 'Close rental' }]);
    expect(signGate('submit', { ...r, stageState: { open: 'signed' } }).reason).toBe('Close rental not signed');
  });
  it('rental plain Open Rental visit still needs only open', () => {
    const visit = { collected: false, delivered: false, returned: false, rentalLeg: 'open' as const, openClose: false };
    const r = base({ kind: 'rental', job: job({ isOpenRental: true, visit }), rentalLeg: 'open' });
    expect(keys('delivered', r)).toEqual(['open']);
    expect(keys('submit', r)).toEqual(['open']);
  });
  it('exchange submit/return ignore a rentalLeg', () => {
    expect(keys('return', base({ rentalLeg: 'close' }))).toEqual(['cust-out', 'repl-in']);
    expect(keys('submit', base({ rentalLeg: 'open' }))).toEqual(['cust-in', 'repl-out', 'cust-out', 'repl-in']);
  });
  it('breakdown needs nothing for any action', () => {
    for (const a of ['collected', 'delivered', 'return', 'submit'] as const) {
      expect(keys(a, base({ kind: 'breakdown' }))).toEqual([]);
    }
  });
});

describe('signGate', () => {
  it('lists unsigned and absent stages as missing, with labels', () => {
    const r = signGate('collected', { ...base(), stageState: { 'cust-in': 'signed' } });
    expect(r.missing).toEqual([{ sectionKey: 'repl-out', label: 'Replacement · Out' }]);
    expect(r.unknown).toBe(false);
    expect(r.reason).toBe('Replacement · Out not signed');
  });
  it('joins several labels in stage order', () => {
    const r = signGate('collected', { ...base(), stageState: {} });
    expect(r.reason).toBe('Sign on the voucher first: Customer car · In, Replacement · Out');
  });
  it('is clear when everything is signed', () => {
    const r = signGate('collected', { ...base(), stageState: { 'cust-in': 'signed', 'repl-out': 'signed' } });
    expect(r).toEqual({ missing: [], unknown: false, reason: null });
  });
  it('unknown is neither missing nor satisfied', () => {
    const r = signGate('collected', { ...base(), stageState: { 'cust-in': 'unknown', 'repl-out': 'signed' } });
    expect(r.missing).toEqual([]);
    expect(r.unknown).toBe(true);
    expect(r.reason).toBeNull();
  });
  it('unknown alongside unsigned: reason covers only the missing one', () => {
    const r = signGate('collected', { ...base(), stageState: { 'cust-in': 'unknown', 'repl-out': 'unsigned' } });
    expect(r.unknown).toBe(true);
    expect(r.reason).toBe('Replacement · Out not signed');
  });
});

describe('gateReason', () => {
  it('null for none, single and multi copy', () => {
    expect(gateReason([])).toBeNull();
    expect(gateReason([{ label: 'Open rental' }])).toBe('Open rental not signed');
    expect(gateReason([{ label: 'A' }, { label: 'B' }])).toBe('Sign on the voucher first: A, B');
  });
});

describe('a return-only job (Returning of Vehicle visits only)', () => {
  const back = base({ job: withRepl({ returnOnly: true }) });

  it('Submit needs the return stages only', () => {
    expect(keys('submit', back)).toEqual(['cust-out', 'repl-in']);
  });

  it('Submit with the replacement staying out: customer car out only', () => {
    expect(keys('submit', { ...back, replacementKept: true })).toEqual(['cust-out']);
  });

  it('Collected waits for nothing (no collection stage)', () => {
    expect(keys('collected', back)).toEqual([]);
  });

  it('signed return stages pass Submit', () => {
    const gate = signGate('submit', { ...back, stageState: { 'cust-out': 'signed', 'repl-in': 'signed' } });
    expect(gate.reason).toBeNull();
  });
});
