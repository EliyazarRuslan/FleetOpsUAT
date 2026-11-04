/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';

const m = vi.hoisted(() => ({ listQueued: vi.fn(async (): Promise<unknown[]> => []) }));
vi.mock('@/lib/offline/queue', () => ({ listQueued: m.listQueued }));
vi.mock('@/lib/offline/vehicleCondition', () => ({ loadConditionDraft: vi.fn(async () => null) }));
vi.mock('./readingsConfirm', () => ({ loadReadingsConfirm: vi.fn(async () => null) }));
vi.mock('@/lib/mobile/client', () => ({
  mobileApi: { get: vi.fn(async () => ({ sections: [] })) },
  MobileApiError: class extends Error {},
}));

import { useVoucherConditions } from './useVoucherConditions';

const template = {
  sections: [{ key: 'bodywork', title: 'Bodywork', fields: [], signatures: [], condition: { role: 'CHECKLIST', vehicle: 'PRIMARY', walkaround: 'REQUIRED' } }],
} as unknown as VoucherTemplate;

const shot = {
  id: 'q1', url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt: 1,
  body: { fields: { category: 'vehicle-condition', conditionId: 'c1', kind: 'WALKAROUND', angle: 'FRONT' } },
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', 'true');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('useVoucherConditions — queued walk-around shots', () => {
  it('pre-open flag only: reads the queued walk-around shots per condition', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    m.listQueued.mockResolvedValue([shot]);
    const { result } = renderHook(() => useVoucherConditions('7', template), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.walkaroundQueued?.get('c1')).toEqual([{ conditionId: 'c1', angle: 'FRONT', clientPhotoId: 'q1', failed: false }]);
  });

  it('walk-around set off (no damage billing, no pre-open): the queue is never read', async () => {
    const { result } = renderHook(() => useVoucherConditions('7', template), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(m.listQueued).not.toHaveBeenCalled();
    expect(result.current.walkaroundQueued?.size).toBe(0);
  });
});
