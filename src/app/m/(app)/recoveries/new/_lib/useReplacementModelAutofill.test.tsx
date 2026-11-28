/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import type { FormState } from '../_components/types';

const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/mobile/client', () => ({ mobileApi: { get: m.get } }));

import { useReplacementModelAutofill } from './useFleetAutofill';

const MODELS: Record<string, string> = { SKR5600K: 'BMW 330I', SMD6240J: 'TOYOTA COROLLA' };

function baseForm(): FormState {
  return {
    vehicleNumber: 'SNL451C',
    vehicleModel: 'BMW 318I LCI ALED',
    replacementVehicle: '',
    replacementVehicleModel: '',
  } as FormState;
}

function setup(online = true, cached: (p: string) => FleetPlateSummary | undefined = () => undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => {
      const [form, setForm] = useState<FormState>(baseForm);
      useReplacementModelAutofill(form, setForm, online, cached);
      return { form, setForm };
    },
    { wrapper },
  );
}

async function typePlate(h: ReturnType<typeof setup>, plate: string) {
  act(() => h.result.current.setForm((f) => ({ ...f, replacementVehicle: plate })));
  // Debounce, then let the lookup resolve and the autofill effect run.
  for (const ms of [450, 50, 50]) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  m.get.mockImplementation(async (url: string) => {
    const plate = new URL(url, 'http://x').searchParams.get('plate') ?? '';
    const model = MODELS[plate];
    return model ? { vehicleNumber: plate, vehicleModel: model, company: null, customerName: null, obuNumber: null, fuelType: null, workshop: null } : null;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useReplacementModelAutofill', () => {
  it('fills the Replacement Model from the looked-up replacement plate', async () => {
    const h = setup();
    await typePlate(h, 'SKR5600K');
    expect(m.get).toHaveBeenCalledWith('/api/mobile/vehicle-lookup?plate=SKR5600K', expect.anything());
    expect(h.result.current.form.replacementVehicleModel).toBe('BMW 330I');
    expect(h.result.current.form.vehicleModel).toBe('BMW 318I LCI ALED');
  });

  it('follows a changed plate while the model is still the autofill, and clears it with the plate', async () => {
    const h = setup();
    await typePlate(h, 'SKR5600K');
    await typePlate(h, 'SMD6240J');
    expect(h.result.current.form.replacementVehicleModel).toBe('TOYOTA COROLLA');
    await typePlate(h, '');
    expect(h.result.current.form.replacementVehicleModel).toBe('');
  });

  it('never overwrites a model the SRT typed', async () => {
    const h = setup();
    act(() => h.result.current.setForm((f) => ({ ...f, replacementVehicleModel: 'BMW 330I M SPORT' })));
    await typePlate(h, 'SKR5600K');
    expect(h.result.current.form.replacementVehicleModel).toBe('BMW 330I M SPORT');
  });

  it('leaves the model blank for an unknown plate', async () => {
    const h = setup();
    await typePlate(h, 'ZZZ9999Z');
    expect(h.result.current.form.replacementVehicleModel).toBe('');
  });

  it('uses the cached fleet snapshot offline', async () => {
    const h = setup(false, (p) => (p === 'SKR5600K' ? { vehicleNumber: 'SKR5600K', vehicleModel: 'BMW 330I' } : undefined));
    await typePlate(h, 'SKR5600K');
    expect(m.get).not.toHaveBeenCalled();
    expect(h.result.current.form.replacementVehicleModel).toBe('BMW 330I');
  });
});
