/** @vitest-environment jsdom */
// Back-To-Back sign rules on the job page (signRules via useSignGates):
// R's Submit waits for the B job's Customer car · In; a B job's Replacement · Out is waived.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import type { ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';

const m = vi.hoisted(() => ({ get: vi.fn(), items: [] as unknown[] }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: vi.fn() },
}));
vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabledInBrowserBundle: () => true }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => true }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: m.items, online: true }) }));
vi.mock('@/lib/offline/vehicleCondition', () => ({ loadConditionDraft: vi.fn(async () => null) }));
vi.mock('@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm', () => ({ loadReadingsConfirm: vi.fn(async () => null) }));

import { B_JOB_GATE_KEY } from '@/lib/backToBack/signRules';
import { useSignGates, type UseSignGatesArgs } from './useSignGates';

const section = (sectionKey: string, locked = false): ConditionsSection =>
  ({ sectionKey, role: 'CHECK_IN', locked, condition: null, baseline: null }) as ConditionsSection;

/** R's job: Ready To Return, its return visit already returned by the Back-To-Back (A kept). */
const R_CARD = {
  id: 'job-R', vehicleNumber: 'SNB1234A', status: 'READY_RETURN', replacementVehicle: 'SKA5678B', replacementDecision: 'NEEDED',
  workshopPairs: [], backToBackBJobId: 'job-B',
} as unknown as DetailingCard;
/** B's job: B collected on the B2B visit, A is its replacement (went out on R's job). */
const B_CARD = {
  id: 'job-B', vehicleNumber: 'SGB2222B', status: 'WORKSHOP', replacementVehicle: 'SKA5678B', replacementDecision: 'NEEDED',
  workshopPairs: [], backToBackParentJobId: 'job-R',
} as unknown as DetailingCard;

let byVoucher: Record<string, ConditionsSection[]>;
let byJob: Record<string, unknown>;
function routeGet(url: string) {
  const voucher = /^\/api\/mobile\/assignments\/([^/]+)\/voucher/.exec(url);
  if (voucher) return Promise.resolve({ voucher: byJob[voucher[1]] ?? null });
  const conditions = /voucher-forms\/(\d+)\/conditions$/.exec(url);
  if (conditions) return Promise.resolve({ sections: byVoucher[conditions[1]] ?? [] });
  if (url.endsWith('/prefill')) return Promise.resolve({ sections: [] });
  return Promise.reject(new Error(`unexpected ${url}`));
}
const ref = (id: number) => ({ id, voucherNo: `VF-${id}`, voucherType: 'exchange-passenger', status: 'DRAFT' });

const ARGS: UseSignGatesArgs = {
  card: R_CARD, ccrName: 'Ali', outcome: null, locked: false, active: true,
  replacement: { kept: true, undecided: false }, collectsFromCustomer: false, onRefused: vi.fn(),
};

function setup(over: Partial<UseSignGatesArgs> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useSignGates({ ...ARGS, ...over }), { wrapper });
}

const R_SIGNED = [section('cust-in', true), section('repl-out', true), section('cust-out', true), section('repl-in')];

beforeEach(() => {
  m.items = [];
  byJob = { 'job-R': ref(10), 'job-B': ref(20) };
  byVoucher = { 10: R_SIGNED, 20: [section('cust-in'), section('repl-out'), section('cust-out'), section('repl-in')] };
  m.get.mockImplementation(routeGet);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('R job (source of a Back-To-Back)', () => {
  it('Submit waits for Vehicle B · In, linked to the B job voucher', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.submit?.reason).toBe('Vehicle B · In not signed'));
    expect(result.current.gates?.submit?.missing.map((s) => s.sectionKey)).toEqual([B_JOB_GATE_KEY]);
    expect(result.current.foreignStages[B_JOB_GATE_KEY]).toEqual({ jobId: 'job-B', voucherId: 20, sectionKey: 'cust-in' });
    // Only Submit: the other presses are R's own.
    expect(result.current.gates?.return?.reason).toBeNull();
  });

  it('B signed in → Submit clears', async () => {
    byVoucher[20] = [section('cust-in', true)];
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.submit).toEqual({ missing: [], unknown: false, reason: null }));
  });

  it('B has no voucher yet → unsigned; the link opens B (no voucher id)', async () => {
    byJob['job-B'] = null;
    const { result } = setup();
    await waitFor(() => expect(result.current.gates?.submit?.reason).toBe('Vehicle B · In not signed'));
    expect(result.current.foreignStages[B_JOB_GATE_KEY]?.voucherId).toBeNull();
  });

  it("the server's refusal naming Vehicle B · In links to B's stage", async () => {
    const onRefused = vi.fn();
    const { result } = setup({ onRefused });
    await waitFor(() => expect(result.current.gates).toBeDefined());
    result.current.refuseFromServer('Vehicle B · In not signed');
    await waitFor(() => expect(result.current.errorStage('Vehicle B · In not signed')).toBe(B_JOB_GATE_KEY));
  });
});

describe('B job', () => {
  it('Replacement · Out is not asked (A went out on the parent job)', async () => {
    byVoucher[20] = [section('cust-in', true), section('repl-out'), section('cust-out'), section('repl-in')];
    const { result } = setup({ card: B_CARD, collectsFromCustomer: true, replacement: { kept: false, undecided: false } });
    await waitFor(() => expect(result.current.gates?.submit).toBeDefined());
    expect(result.current.gates?.submit?.missing.map((s) => s.sectionKey)).not.toContain('repl-out');
    expect(result.current.gates?.collected?.reason).toBeNull();
    expect(result.current.foreignStages).toEqual({});
  });
});

describe('normal job', () => {
  it('no Back-To-Back links → no foreign stages, Replacement · Out asked as before', async () => {
    byJob = { 'job-N': ref(30) };
    byVoucher = { 30: [section('cust-in', true), section('repl-out')] };
    const card = { ...B_CARD, id: 'job-N', backToBackParentJobId: undefined } as unknown as DetailingCard;
    const { result } = setup({ card, collectsFromCustomer: true, replacement: { kept: false, undecided: false } });
    await waitFor(() => expect(result.current.gates?.collected?.reason).toBe('Replacement · Out not signed'));
    expect(result.current.foreignStages).toEqual({});
    expect(m.get.mock.calls.some((c) => String(c[0]).includes('job-B'))).toBe(false);
  });
});
