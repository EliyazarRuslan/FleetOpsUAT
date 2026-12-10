/** @vitest-environment jsdom */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import type { QueuedItem } from '@/lib/offline/queue';
import type { ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { findVoucherTemplate } from '@/app/m/(app)/voucher-forms/_components/formHelpers';

const m = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  marking: true,
  condition: true,
  items: [] as unknown[],
}));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
}));
vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabledInBrowserBundle: () => m.marking }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => m.condition }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: m.items, online: true }) }));
vi.mock('@/lib/offline/vehicleCondition', () => ({ loadConditionDraft: vi.fn(async () => null) }));
vi.mock('@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm', () => ({ loadReadingsConfirm: vi.fn(async () => null) }));

import { MobileApiError } from '@/lib/mobile/client';
import { gatesOf, queuedSignedSections, stageSignStates } from './signGateState';
import { useJobVoucher } from './useJobVoucher';
import { useSignGates, type UseSignGatesArgs } from './useSignGates';

const CARD = { id: '77', vehicleNumber: 'SNB1234A', status: 'IN_PROGRESS', workshopPairs: [] } as unknown as DetailingCard;
const WITH_REPL = { ...CARD, status: 'READY_RETURN', replacementVehicle: 'SLA5555B', replacementDecision: 'YES' } as unknown as DetailingCard;
const VOUCHER = { id: 9, voucherNo: 'VF-000009', voucherType: 'exchange-passenger', status: 'DRAFT' };
const TEMPLATE = findVoucherTemplate('exchange-passenger');

const section = (sectionKey: string, over: Partial<ConditionsSection> = {}): ConditionsSection =>
  ({ sectionKey, role: 'CHECK_IN', locked: false, condition: null, baseline: null, ...over }) as ConditionsSection;
const recorded = { marks: [] } as unknown as ConditionsSection['condition'];
const signItem = (slotKey: string, voucherId = 9, failed = false): QueuedItem =>
  ({ id: `s-${slotKey}`, url: `/api/mobile/voucher-forms/${voucherId}/sign`, method: 'POST', kind: 'voucher-sign', createdAt: 1, body: { slotKey, name: 'Tan' }, ...(failed ? { failed: true } : {}) }) as unknown as QueuedItem;

let conditions: ConditionsSection[] | Error | 'pending';
let voucherReply: Promise<unknown>;
const never = () => new Promise<never>(() => {});
function routeGet(url: string) {
  if (url.startsWith('/api/mobile/assignments/77/voucher')) return voucherReply;
  if (url.endsWith('/conditions')) {
    if (conditions === 'pending') return never();
    return conditions instanceof Error ? Promise.reject(conditions) : Promise.resolve({ sections: conditions });
  }
  if (url.endsWith('/prefill')) return Promise.resolve({ sections: [] });
  return Promise.reject(new Error(`unexpected ${url}`));
}

const ARGS: UseSignGatesArgs = {
  card: CARD,
  ccrName: 'Tan Ah Kow',
  outcome: null,
  locked: false,
  active: true,
  replacement: { kept: false, undecided: false },
  collectsFromCustomer: true,
  onRefused: vi.fn(),
};

function setup(over: Partial<UseSignGatesArgs> = {}, prime?: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  prime?.(qc);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useSignGates({ ...ARGS, ...over }), { wrapper });
}

beforeEach(() => {
  m.marking = true;
  m.condition = true;
  m.items = [];
  voucherReply = Promise.resolve({ voucher: VOUCHER });
  conditions = [section('cust-in'), section('cust-out'), section('repl-out'), section('repl-in')];
  m.get.mockImplementation(routeGet);
});
afterEach(() => {
  onlineManager.setOnline(true);
  cleanup();
  vi.clearAllMocks();
});

describe('stageSignStates', () => {
  const sections = new Map([
    ['cust-in', section('cust-in', { locked: true })],
    ['cust-out', section('cust-out')],
  ]);
  const keys = ['cust-in', 'cust-out', 'repl-in'];

  it('locked → signed; listed and not locked → unsigned; not listed → unknown', () => {
    expect(stageSignStates(keys, { loaded: true, error: false, sections, queued: new Set() })).toEqual({
      'cust-in': 'signed', 'cust-out': 'unsigned', 'repl-in': 'unknown',
    });
  });

  it('a sign still queued on this phone counts as signed', () => {
    expect(stageSignStates(keys, { loaded: true, error: false, sections, queued: new Set(['cust-out']) })['cust-out']).toBe('signed');
  });

  it('unreadable (error, or nothing read yet) → unknown, except what is known signed', () => {
    expect(stageSignStates(keys, { loaded: true, error: true, sections, queued: new Set() })).toEqual({
      'cust-in': 'signed', 'cust-out': 'unknown', 'repl-in': 'unknown',
    });
    expect(stageSignStates(keys, { loaded: false, error: false, sections: new Map(), queued: new Set(['repl-in']) })).toEqual({
      'cust-in': 'unknown', 'cust-out': 'unknown', 'repl-in': 'signed',
    });
  });
});

describe('queuedSignedSections', () => {
  it("maps this voucher's queued signs to their stages; set-aside and other vouchers' signs do not count", () => {
    const items = [signItem('cust-in-customer'), signItem('repl-out-customer', 10), signItem('cust-out-customer', 9, true)];
    expect([...queuedSignedSections(items, 9, TEMPLATE)]).toEqual(['cust-in']);
    expect(queuedSignedSections(items, 9, null).size).toBe(0);
  });
});

describe('useSignGates', () => {
  it('is off when job marking or vehicle condition is off on the phone', async () => {
    m.marking = false;
    expect(setup().result.current.gates).toBeUndefined();
    m.marking = true;
    m.condition = false;
    const { result } = setup();
    expect(result.current.gates).toBeUndefined();
    expect(result.current.stageUnmarked).toBe(false);
    expect(result.current.refusal('collected')).toBeNull();
  });

  it('is off while the visit is not live (not started, filed, review)', async () => {
    const { result } = setup({ active: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.gates).toBeUndefined();
  });

  it('blocks Collected on the unsigned customer car in, and asks for it to be marked', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected?.reason).toBe('Customer car · In not signed'));
    expect(result.current.stageUnmarked).toBe(true);
    expect(result.current.voucherId).toBe(9);
    expect(result.current.refusal('collected')).toBe('Customer car · In not signed');
  });

  it('a recorded stage is fine for the section; a signed one clears the gate', async () => {
    conditions = [section('cust-in', { condition: recorded }), section('cust-out')];
    const recordedOnly = setup();
    await waitFor(() => expect(recordedOnly.result.current.gates?.collected?.reason).toBe('Customer car · In not signed'));
    expect(recordedOnly.result.current.stageUnmarked).toBe(false);
    cleanup();

    conditions = [section('cust-in', { locked: true, condition: recorded }), section('cust-out')];
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected).toEqual({ missing: [], unknown: false, reason: null }));
  });

  it('a sign queued offline counts as signed', async () => {
    m.items = [signItem('cust-in-customer')];
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected?.reason).toBeNull());
    expect(result.current.gates?.collected?.unknown).toBe(false);
  });

  it("conditions that can't be read never block: unknown", async () => {
    conditions = new MobileApiError('Server error', 500);
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected?.unknown).toBe(true));
    expect(result.current.gates?.collected?.reason).toBeNull();
    expect(result.current.stageUnmarked).toBe(false);
  });

  it('Return: a replacement that may still stay out does not block the button, but does at the press', async () => {
    conditions = [section('cust-in', { locked: true }), section('repl-out', { locked: true }), section('cust-out', { locked: true }), section('repl-in')];
    const { result } = setup({ card: WITH_REPL, replacement: { kept: false, undecided: true } });
    await waitFor(() => expect(result.current.gates?.return).toEqual({ missing: [], unknown: false, reason: null }));
    expect(result.current.refusal('return', false)).toBe('Replacement · In not signed');
    expect(result.current.refusal('return', true)).toBeNull();
  });

  it('Return: a replacement coming back must be signed in', async () => {
    conditions = [section('cust-in', { locked: true }), section('repl-out', { locked: true }), section('cust-out'), section('repl-in')];
    const { result } = setup({ card: WITH_REPL });
    await waitFor(() => expect(result.current.gates?.return?.reason).toBe('Sign on the voucher first: Customer car · Out, Replacement · In'));
    expect(result.current.gates?.return?.missing[0]?.sectionKey).toBe('cust-out');
  });

  it('a press re-checks its gate: refused with the reason, else it runs', async () => {
    conditions = [section('cust-in'), section('cust-out', { locked: true })];
    const onRefused = vi.fn();
    const run = vi.fn();
    const { result } = setup({ onRefused });
    await waitFor(() => expect(result.current.gates?.collected?.reason).toBe('Customer car · In not signed'));
    result.current.guard('collected', run)();
    expect(run).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledWith('Customer car · In not signed');
    result.current.guard('return', run)();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('after the Return check, the press is judged on what the CCR declared', async () => {
    conditions = [section('cust-in', { locked: true }), section('repl-out', { locked: true }), section('cust-out', { locked: true }), section('repl-in')];
    const onRefused = vi.fn();
    const run = vi.fn();
    const { result } = setup({ card: WITH_REPL, replacement: { kept: false, undecided: true }, onRefused });
    await waitFor(() => expect(result.current.gates?.return?.reason).toBeNull());
    result.current.guard('return', run, false)();
    expect(onRefused).toHaveBeenCalledWith('Replacement · In not signed');
    result.current.guard('return', run, true)();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gates off: every press runs', () => {
    m.marking = false;
    const run = vi.fn();
    setup().result.current.guard('submit', run)();
    expect(run).toHaveBeenCalled();
  });
});

describe('useSignGates — fix round 1', () => {
  it('no voucher yet: every required stage is unsigned and the link goes to the marking on this page', async () => {
    voucherReply = Promise.resolve({ voucher: null });
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected?.reason).toBe('Customer car · In not signed'));
    expect(result.current.linkTarget).toEqual({ kind: 'marking' });
    expect(result.current.stageUnmarked).toBe(true);
    expect(result.current.voucherId).toBeNull();
  });

  it('voucher lookup unreachable: all unknown (soft notice), never blocked', async () => {
    voucherReply = Promise.reject(new MobileApiError('Server error', 500));
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected).toEqual({ missing: [], unknown: true, reason: null }));
    expect(result.current.stageUnmarked).toBe(false);
  });

  it('voucher lookup still loading: buttons as today, presses run', () => {
    voucherReply = never();
    const run = vi.fn();
    const { result } = setup();
    expect(result.current.gates).toBeUndefined();
    result.current.guard('collected', run)();
    expect(run).toHaveBeenCalled();
  });

  it('conditions on their first load: no gate, no notice, presses run', async () => {
    conditions = 'pending';
    const run = vi.fn();
    const { result } = setup();
    await waitFor(() => expect(result.current.voucherId).toBe(9));
    expect(result.current.gates).toBeUndefined();
    result.current.guard('collected', run)();
    expect(run).toHaveBeenCalled();
  });

  it('offline with no conditions read: unknown (soft notice)', async () => {
    onlineManager.setOnline(false);
    const { result } = setup({}, (qc) => qc.setQueryData(['mobile-job-voucher', '77', 'exchange'], VOUCHER));
    await waitFor(() => expect(result.current.gates?.collected?.unknown).toBe(true));
    expect(result.current.gates?.collected?.reason).toBeNull();
  });

  it('a stage the read list does not hold is not "unmarked" (server condition off)', async () => {
    conditions = [];
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.collected?.unknown).toBe(true));
    expect(result.current.stageUnmarked).toBe(false);
  });

  it('a press refused at the press keeps the stage for the alert link', async () => {
    const onRefused = vi.fn();
    const { result } = setup({ onRefused });
    await waitFor(() => expect(result.current.gates?.collected?.reason).toBe('Customer car · In not signed'));
    act(() => result.current.guard('collected', vi.fn())());
    expect(result.current.errorStage('Customer car · In not signed')).toBe('cust-in');
    expect(result.current.errorStage('Something else')).toBeNull();
    expect(result.current.linkTarget).toEqual({ kind: 'voucher', voucherId: 9 });
  });

  it("the server's Submit refusal is shown with a link to the first stage it names", async () => {
    const onRefused = vi.fn();
    const { result } = setup({ card: WITH_REPL, onRefused });
    await waitFor(() => expect(result.current.voucherId).toBe(9));
    const message = 'Sign on the voucher first: Replacement · In, Customer car · Out';
    act(() => result.current.refuseFromServer(message));
    expect(onRefused).toHaveBeenCalledWith(message);
    expect(result.current.errorStage(message)).toBe('cust-out');
    act(() => result.current.refuseFromServer('Something unknown'));
    expect(result.current.errorStage('Something unknown')).toBeNull();
  });
});


describe('gatesOf — I5: Collected / Delivered gate the hand-over only on the visit that takes the car from the customer', () => {
  const facts = (over: Record<string, unknown> = {}) => ({
    isOpenRental: false, replacementVehicle: 'SLA5555B', replacementDecision: 'YES', status: 'IN_PROGRESS', returnStagesOpen: false,
    visit: { collected: false, delivered: false, returned: false, rentalLeg: null }, ...over,
  });
  const exchange = { kind: 'exchange' as const, facts: facts(), stageState: {} };

  it('the collecting visit: Collected and Delivered ask for the collection stages', () => {
    const g = gatesOf(exchange, false, true);
    expect(g.collected.reason).toBe('Sign on the voucher first: Customer car · In, Replacement · Out');
    expect(g.delivered.reason).toBe('Sign on the voucher first: Customer car · In, Replacement · Out');
  });

  it('a visit in between (car already in our hands): Collected and Delivered are not gated; Submit still is', () => {
    const g = gatesOf(exchange, false, false);
    expect(g.collected).toEqual({ missing: [], unknown: false, reason: null });
    expect(g.delivered).toEqual({ missing: [], unknown: false, reason: null });
    expect(g.submit.reason).toBe('Sign on the voucher first: Customer car · In, Replacement · Out');
  });

  it('rental legs keep their own rules', () => {
    const close = { kind: 'rental' as const, facts: facts({ isOpenRental: true, visit: { collected: false, delivered: false, returned: false, rentalLeg: 'close' } }), stageState: {} };
    expect(gatesOf(close, false, false).collected.reason).toBe('Close rental not signed');
    const open = { ...close, facts: facts({ isOpenRental: true, visit: { collected: false, delivered: false, returned: false, rentalLeg: 'open' } }) };
    expect(gatesOf(open, false, false).delivered.reason).toBe('Open rental not signed');
  });
});

describe('useSignGates — final fix wave', () => {
  it('I5: not the collecting visit → Collected runs at the press', async () => {
    const run = vi.fn();
    const { result } = setup({ collectsFromCustomer: false });
    await waitFor(() => expect(result.current.gates?.submit?.reason).toBe('Customer car · In not signed'));
    expect(result.current.gates?.collected?.reason).toBeNull();
    expect(result.current.refusal('collected')).toBeNull();
    result.current.guard('collected', run)();
    expect(run).toHaveBeenCalled();
  });

  it('I1: the other recovery form is signed (OTHER_FORM_SIGNED from the marking block) → the job is not gated', async () => {
    voucherReply = Promise.resolve({ voucher: null });
    m.post.mockRejectedValue(new MobileApiError('A signed Service Breakdown Form is already on this job.', 409, 'OTHER_FORM_SIGNED'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    // The condition block's own useJobVoucher (a separate instance) meets the refusal.
    const { result } = renderHook(() => ({ gates: useSignGates(ARGS), block: useJobVoucher(CARD, 'Tan Ah Kow') }), { wrapper });
    await waitFor(() => expect(result.current.gates.gates?.collected?.reason).toBe('Customer car · In not signed'));
    await act(async () => {
      await result.current.block.start('exchange-passenger').catch(() => undefined);
    });
    await waitFor(() => expect(result.current.block.conflict).toBe('A signed Service Breakdown Form is already on this job.'));
    expect(result.current.gates.gates).toBeUndefined();
    expect(result.current.gates.refusal('collected')).toBeNull();
    expect(result.current.gates.refusal('submit')).toBeNull();
  });
});

describe('useSignGates — an Open-Close trip on two rental vouchers', () => {
  const TRIP = {
    ...CARD,
    isOpenRental: true,
    workshopPairs: [{ workshop: '', scope: 'Open-Close Rental', seq: 1, mine: true, completed: false, unsuccessful: false, collected: false, delivered: false, returned: false, photos: [] }],
  } as unknown as DetailingCard;
  const OPEN_V = { id: 21, voucherNo: 'VF-000021', voucherType: 'rental-st-open-passenger', status: 'DRAFT' };
  const CLOSE_V = { id: 22, voucherNo: 'VF-000022', voucherType: 'rental-st-close-passenger', status: 'DRAFT' };

  function route(close: typeof CLOSE_V | null, closeSigned: boolean) {
    m.get.mockImplementation((url: string) => {
      if (url.includes('leg=open')) return Promise.resolve({ voucher: OPEN_V });
      if (url.includes('leg=close')) return Promise.resolve({ voucher: close, link: { kind: 'none' } });
      if (url.endsWith('/21/conditions')) return Promise.resolve({ sections: [section('open', { locked: true })] });
      if (url.endsWith('/22/conditions')) return Promise.resolve({ sections: [section('close', { locked: closeSigned })] });
      if (url.endsWith('/prefill')) return Promise.resolve({ sections: [] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });
  }

  it('reads each leg from its own voucher: Open signed on one, Close signed on the other → Submit is clear', async () => {
    route(CLOSE_V, true);
    const { result } = setup({ card: TRIP, collectsFromCustomer: false });
    await waitFor(() => expect(result.current.gates?.submit).toEqual({ missing: [], unknown: false, reason: null }));
    expect(result.current.gates?.delivered?.reason).toBeNull();
  });

  it('Delivered needs only the Open; Submit waits for the Close', async () => {
    route(CLOSE_V, false);
    const { result } = setup({ card: TRIP, collectsFromCustomer: false });
    await waitFor(() => expect(result.current.gates?.submit?.reason).toBe('Close rental not signed'));
    expect(result.current.gates?.delivered?.reason).toBeNull();
    // Two vouchers: a refusal leads to the marking on this page, where both blocks are.
    expect(result.current.linkTarget).toEqual({ kind: 'marking' });
  });

  it('no Close voucher yet: the close stage is unsigned', async () => {
    route(null, false);
    const { result } = setup({ card: TRIP, collectsFromCustomer: false });
    await waitFor(() => expect(result.current.gates?.submit?.missing.map((s) => s.sectionKey)).toEqual(['close']));
    expect(result.current.gates?.delivered?.reason).toBeNull();
  });
});
