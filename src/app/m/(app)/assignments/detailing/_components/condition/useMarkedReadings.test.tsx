/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { useMarkedReadings } from './useMarkedReadings';

const NOW = new Date('2026-11-23T06:00:00.000Z');
const STARTED = '2026-11-23T05:00:00.000Z';
const TAKEN = '2026-11-23T05:30:00.000Z';
const CARD = {
  id: '77', vehicleNumber: 'SMZ2632Y', vehicleType: 'Sedan', isOpenRental: false, status: 'IN_PROGRESS',
  replacementVehicle: 'SMD6240J', replacementDecision: 'NEEDED', workshopPairs: [],
} as unknown as DetailingCard;
const VOUCHER = { id: 5, voucherNo: 'VF-000005', voucherType: 'exchange-passenger', status: 'DRAFT' };
const VOUCHER_KEY = ['mobile-job-voucher', '77', 'exchange'];
const CONDITIONS_KEY = ['mobile-voucher-conditions', '5'];
const DRAFTS_KEY = ['mobile-voucher-condition-drafts', '5', 'cust-in,repl-out,cust-out,repl-in'];
const readings = (odometerKm: number | null, capturedAt: string | null = TAKEN) => ({
  id: 'c1', diagramType: 'CAR', marks: [], odometerKm, energy: 'FUEL', fuelEighths: 4, batteryPct: null, capturedAt,
});
const stage = (sectionKey: string, condition: unknown) => ({ sectionKey, role: 'CHECK_IN', locked: false, baseline: null, condition });
const reading = (odometer: number) => ({ odometer, energy: 'FUEL', fuelEighths: 4, batteryPct: null });

let qc: QueryClient;
const read = (card: DetailingCard | null = CARD, atReturn = false, visitStartedAt: string | null = STARTED) => {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useMarkedReadings({ card, workshopPairs: [], visit: { startedAt: visitStartedAt }, atReturn }), { wrapper });
};

beforeEach(() => {
  qc = new QueryClient();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', '1');
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', '1');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('useMarkedReadings', () => {
  it('is nothing until the job has a voucher with marking on it', () => {
    expect(read().result.current).toEqual({ customer: null, replacement: null });
    qc.setQueryData(VOUCHER_KEY, 'not-for-caller');
    expect(read().result.current).toEqual({ customer: null, replacement: null });
    qc.setQueryData(VOUCHER_KEY, null);
    expect(read().result.current).toEqual({ customer: null, replacement: null });
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', null), stage('repl-out', null)]);
    expect(read().result.current).toEqual({ customer: null, replacement: null });
    expect(read(null).result.current).toEqual({ customer: null, replacement: null });
  });

  it('is nothing with the flag off, whatever is cached', () => {
    vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', '');
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300))]);
    expect(read().result.current).toEqual({ customer: null, replacement: null });
  });

  it('gives each vehicle the reading of its stage at the collection moment, and follows the marking as it is saved', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300)), stage('repl-out', null), stage('cust-out', readings(1)), stage('repl-in', readings(2))]);
    const { result } = read();
    expect(result.current).toEqual({ customer: reading(147300), replacement: null });
    act(() => {
      qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300)), stage('repl-out', readings(52010))]);
    });
    expect(result.current).toEqual({ customer: reading(147300), replacement: reading(52010) });
  });

  it('reads the return stages once the job is at the return moment', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300)), stage('repl-out', readings(52010)), stage('cust-out', readings(147900)), stage('repl-in', readings(52400))]);
    expect(read(CARD, true).result.current).toEqual({ customer: reading(147900), replacement: reading(52400) });
  });

  it('takes the marking kept on this phone over the server’s older copy', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300))]);
    qc.setQueryData(DRAFTS_KEY, {
      walkaround: [], confirms: [],
      drafts: [['cust-in', { savedAt: 1, payload: { id: 'd1', marks: [], odometerKm: 147355, energy: 'FUEL', fuelEighths: 4, batteryPct: null, capturedAt: TAKEN } }]],
    });
    expect(read().result.current.customer).toEqual(reading(147355));
  });

  it('leaves out a marking from before this visit started, and a job with no replacement', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300, '2026-11-20T05:30:00.000Z')), stage('repl-out', readings(52010))]);
    expect(read().result.current).toEqual({ customer: null, replacement: reading(52010) });
    const alone = { ...CARD, replacementVehicle: null } as DetailingCard;
    expect(read(alone).result.current.replacement).toBeNull();
  });

  it('is nothing on a rental job (its stages are not these vehicles’ checks)', () => {
    qc.setQueryData(['mobile-job-voucher', '77', 'rental'], VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('open', readings(147300))]);
    expect(read({ ...CARD, isOpenRental: true } as DetailingCard).result.current).toEqual({ customer: null, replacement: null });
  });

  it('keeps the same object while nothing changes, and makes no request', () => {
    qc.setQueryData(VOUCHER_KEY, VOUCHER);
    qc.setQueryData(CONDITIONS_KEY, [stage('cust-in', readings(147300))]);
    const { result, rerender } = read();
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(fetch).not.toHaveBeenCalled();
  });
});
