/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { useConditionPeekLine } from './useConditionPeekLine';

const CARD = { id: '77', vehicleNumber: 'SNB1234A', vehicleType: 'Sedan', isOpenRental: false, status: 'IN_PROGRESS', workshopPairs: [] } as unknown as DetailingCard;
const VOUCHER = { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'DRAFT' };
const VOUCHER_KEY = ['mobile-job-voucher', '77', 'exchange'];
const CONDITIONS_KEY = ['mobile-voucher-conditions', '5'];
const mark = (id: string, status: string) => ({ id, view: 'LEFT', x: 0.5, y: 0.5, damageType: 'DENT', severity: 'MINOR', note: '', status });
const stage = (sectionKey: string, marks: unknown[] | null, locked = false) => ({
  sectionKey, role: 'CHECK_IN', locked, baseline: null, condition: marks ? { id: 'c1', diagramType: 'CAR', marks } : null,
});

let qc: QueryClient;
const line = (card: DetailingCard | null = CARD) => {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useConditionPeekLine(card), { wrapper });
};

beforeEach(() => {
  qc = new QueryClient();
  vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', '1');
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', '1');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('useConditionPeekLine', () => {
  it('is nothing until the block has read the job’s voucher, and nothing for a caller not on the job', () => {
    expect(line().result.current).toBeNull();
    qc.setQueryData(VOUCHER_KEY, 'not-for-caller');
    expect(line().result.current).toBeNull();
    expect(line(null).result.current).toBeNull();
  });

  it('is nothing with the flag off, whatever is cached', () => {
    vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', '');
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', [mark('a', 'NEW')])]);
    expect(line().result.current).toBeNull();
  });

  it('reads Not recorded before the job has a voucher', () => {
    qc.setQueryData(VOUCHER_KEY, null);
    expect(line().result.current).toBe('Vehicle condition · Not recorded');
  });

  it('carries the current stage’s summary, and follows the block’s data as it changes', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', null), stage('cust-out', null)]);
    const { result } = line();
    expect(result.current).toBe('Vehicle condition · Not recorded');
    act(() => {
      qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', [mark('a', 'NEW'), mark('b', 'PRE_EXISTING'), mark('c', 'PRE_EXISTING')])]);
    });
    expect(result.current).toBe('Vehicle condition · 3 marks · 1 new');
  });

  it('is the stage the job is at: the return stage once the job is ready to return', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', [mark('a', 'NEW')], true), stage('cust-out', null)]);
    expect(line().result.current).toBe('Vehicle condition · Signed · 1 mark');
    expect(line({ ...CARD, status: 'READY_RETURN' } as DetailingCard).result.current).toBe('Vehicle condition · Not recorded');
  });

  it('shows a mark kept on this phone', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', null)]);
    qc.setQueryData(['mobile-voucher-condition-drafts', '5', 'cust-in,repl-out,cust-out,repl-in'], {
      walkaround: [], confirms: [], drafts: [['cust-in', { savedAt: 1, payload: { id: 'd1', marks: [mark('a', 'NEW')] } }]],
    });
    expect(line().result.current).toBe('Vehicle condition · 1 mark · 1 new · on this phone');
  });

  it('only reads what the block has loaded: no request, and no query of its own', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    line();
    expect(fetch).not.toHaveBeenCalled();
    expect(qc.getQueryCache().find({ queryKey: VOUCHER_KEY })?.getObserversCount()).toBe(0);
    expect(qc.getQueryCache().find({ queryKey: CONDITIONS_KEY })).toBeUndefined();
  });
});

describe('useConditionPeekLine — a rental leg on its own voucher', () => {
  const CLOSE_VISIT = [{ workshop: '', scope: 'Close Rental', seq: 1, mine: true, completed: false, unsuccessful: false, collected: false, delivered: false, returned: false, photos: [] }];
  const RENTAL = { ...CARD, isOpenRental: true, workshopPairs: CLOSE_VISIT } as unknown as DetailingCard;
  const CLOSE_V = { id: 5, voucherNo: 'VF-000005', voucherType: 'rental-st-close-passenger', status: 'DRAFT' };

  it("reads the Close leg's voucher, whatever plate it was asked for", () => {
    expect(line(RENTAL).result.current).toBeNull();
    qc.setQueryData(['mobile-job-voucher', '77', 'rental', 'close', ''], { voucher: CLOSE_V, link: null });
    qc.setQueryData(CONDITIONS_KEY, [stage('close', [mark('a', 'NEW')])]);
    expect(line(RENTAL).result.current).toMatch(/^Vehicle condition · /);
    expect(line(RENTAL).result.current).not.toBe('Vehicle condition · Not recorded');
  });
});
