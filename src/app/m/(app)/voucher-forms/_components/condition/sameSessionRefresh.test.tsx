/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mobileApi } from '@/lib/mobile/client';
import { saveConditionOrQueue } from '@/lib/offline/vehicleCondition';
import SectionCondition from './SectionCondition';
import StageDriven from './StageDriven';
import { resetConditionGates } from './conditionGate';
import type { ConditionsSection } from './conditionApi';
import { useVoucherConditions, type VoucherConditions } from './useVoucherConditions';
import { installPointerEvent, stubSvgBox, uuid } from './conditionTestUtils';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';

vi.mock('@/lib/offline/vehicleCondition', () => ({
  saveConditionOrQueue: vi.fn(),
  loadConditionDraft: vi.fn(async () => null),
}));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn(), listQueued: vi.fn(async () => []) }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn() }));
vi.mock('./readingsConfirm', async (orig) => ({
  ...(await orig<object>()),
  saveReadingsConfirm: vi.fn(async () => undefined),
  loadReadingsConfirm: vi.fn(async () => null),
}));
vi.mock('@/lib/mobile/currentPosition', () => ({ useCapturePosition: () => ({ capture: async () => ({ status: 'DENIED' }), last: null, pending: false }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), mobileApi: { get: vi.fn() } }));

beforeAll(() => { installPointerEvent(); stubSvgBox(); });
beforeEach(() => {
  resetConditionGates();
  vi.mocked(saveConditionOrQueue).mockReset();
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', '1');
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const section = (key: string, km: number): ConditionsSection => ({
  sectionKey: key, role: key === 'cust-in' ? 'CHECK_IN' : 'CHECK_OUT', locked: false, baseline: null,
  condition: { id: uuid(km), diagramType: 'CAR', vehicleNumber: 'SNB1A', odometerKm: km, energy: 'FUEL', fuelEighths: 4, batteryPct: null, remarks: '', capturedAt: null, lockedAt: null, marks: [] },
});

describe('condition save refreshes the voucher conditions', () => {
  const props = (refresh: () => void) => ({
    voucherId: '7', sectionKey: 'cust-in', spec: { role: 'CHECK_IN', vehicle: 'PRIMARY' } as const, readOnly: false,
    data: { enabled: true, loading: false, error: false, conditions: new Map(), prefill: new Map(), drafts: new Map(), confirms: new Map(), refresh } satisfies VoucherConditions,
  });
  const edit = () => fireEvent.change(screen.getByRole('textbox', { name: 'Odometer' }), { target: { value: '10000' } });

  it('once, when a save reaches the server', async () => {
    vi.mocked(saveConditionOrQueue).mockResolvedValue({ status: 'saved', data: { condition: { marks: [] } } } as never);
    const refresh = vi.fn();
    render(<SectionCondition {...props(refresh)} />);
    edit();
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(saveConditionOrQueue).toHaveBeenCalledTimes(1);
  });

  it('not when the save was only queued on the phone', async () => {
    vi.mocked(saveConditionOrQueue).mockResolvedValue({ status: 'queued' });
    const refresh = vi.fn();
    render(<SectionCondition {...props(refresh)} />);
    edit();
    await waitFor(() => expect(saveConditionOrQueue).toHaveBeenCalledTimes(1), { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('useVoucherConditions.refresh', () => {
  it('re-reads GET /conditions so a later stage sees the stage saved in this session', async () => {
    const template = getVoucherTemplate('exchange-passenger');
    let sections: ConditionsSection[] = [];
    vi.mocked(mobileApi.get).mockImplementation(async (url: string) => {
      if (url.endsWith('/conditions')) return { sections };
      return { sections: [] };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useVoucherConditions('7', template), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.conditions.get('cust-in')).toBeUndefined();

    sections = [section('cust-in', 10000)];
    result.current.refresh?.();
    await waitFor(() => expect(result.current.conditions.get('cust-in')?.condition?.odometerKm).toBe(10000));
    render(<StageDriven earlierKm={result.current.conditions.get('cust-in')?.condition?.odometerKm ?? null} laterKm={10060} />);
    expect(screen.getByText('Driven during service: 60 km')).toBeInTheDocument();
  });
});
