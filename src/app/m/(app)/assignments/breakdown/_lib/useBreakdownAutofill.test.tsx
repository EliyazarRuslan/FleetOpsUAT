/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { FleetPlateSummary } from '@/server/mobile/fleetLookupDto';
import { INITIAL_BREAKDOWN_STATE, type BreakdownFormState } from '@/components/mobile/breakdown/types';
import type { WorkshopInfo } from '@/lib/mobile/workshopInfo';

const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/mobile/client', () => ({ mobileApi: { get: m.get } }));

import { useBreakdownAutofill } from './useBreakdownAutofill';

const EMPTY_INFO: WorkshopInfo = {
  cceCustomer: null,
  company: null,
  workshop: null,
  accidentTo: null,
  towingVendor: null,
  towPhone: null,
  keyPressRemote: null,
  keyPressManual: null,
  dpsFmp: null,
  nextServicingMileage: null,
  obuInstallBy: null,
  vepInstall: null,
  noReplClause: null,
};

const FLEET: Record<string, { model: string; company: string | null; workshop: string | null }> = {
  SNL451C: { model: 'BMW 318I LCI ALED', company: 'ACME PTE LTD', workshop: 'Esteem' },
  SMD6240J: { model: 'TOYOTA COROLLA', company: 'BETA LTD', workshop: null },
  SKR5600K: { model: 'BMW 330I', company: null, workshop: null },
};

interface Opts {
  online?: boolean;
  locked?: boolean;
  initial?: Partial<BreakdownFormState>;
  cached?: (p: string) => FleetPlateSummary | undefined;
}

function setup({ online = true, locked = false, initial = {}, cached = () => undefined }: Opts = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => {
      const [state, setState] = useState<BreakdownFormState>({ ...INITIAL_BREAKDOWN_STATE, ...initial });
      const autofill = useBreakdownAutofill(state, setState, {
        online,
        lookupPlate: cached,
        locked,
      });
      return { state, setState, ...autofill };
    },
    { wrapper },
  );
}

async function settle() {
  // Debounce, then let the lookup resolve and the autofill effect run.
  for (const ms of [450, 50, 50]) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }
}

async function edit(h: ReturnType<typeof setup>, patch: Partial<BreakdownFormState>) {
  act(() => h.result.current.setState((s) => ({ ...s, ...patch })));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  m.get.mockImplementation(async (url: string) => {
    const plate = new URL(url, 'http://x').searchParams.get('plate') ?? '';
    const row = FLEET[plate];
    return row
      ? {
          vehicleNumber: plate,
          vehicleModel: row.model,
          company: row.company,
          customerName: null,
          obuNumber: null,
          fuelType: null,
          info: { ...EMPTY_INFO, company: row.company, workshop: row.workshop, towingVendor: 'PML' },
        }
      : null;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useBreakdownAutofill', () => {
  it('fills model and company from the vehicle number, never the workshop', async () => {
    const h = setup();
    await edit(h, { vehicleNumber: 'SNL451C' });
    expect(h.result.current.state).toMatchObject({
      model: 'BMW 318I LCI ALED',
      company: 'ACME PTE LTD',
      workshop: '',
    });
  });

  it('returns the workshop information for the SRT to read', async () => {
    const h = setup();
    expect(h.result.current.plateFound).toBe(false);
    await edit(h, { vehicleNumber: 'SNL451C' });
    expect(h.result.current.plateFound).toBe(true);
    expect(h.result.current.workshopInfo).toMatchObject({ workshop: 'Esteem', towingVendor: 'PML' });
    await edit(h, { vehicleNumber: 'ZZZ9999Z' });
    expect(h.result.current.plateFound).toBe(false);
    expect(h.result.current.workshopInfo).toBeNull();
  });

  it('keeps values from the job card and anything the SRT typed', async () => {
    const h = setup({ initial: { model: 'BMW 318I', company: 'Card Co', workshop: 'Performance Motors' } });
    await edit(h, { vehicleNumber: 'SNL451C' });
    expect(h.result.current.state).toMatchObject({
      model: 'BMW 318I',
      company: 'Card Co',
      workshop: 'Performance Motors',
    });
  });

  it('follows a changed plate while the fields still hold the autofill, clearing what the new plate lacks', async () => {
    const h = setup();
    await edit(h, { vehicleNumber: 'SNL451C' });
    await edit(h, { vehicleNumber: 'SMD6240J' });
    expect(h.result.current.state).toMatchObject({ model: 'TOYOTA COROLLA', company: 'BETA LTD', workshop: '' });
  });

  it('stops following a field once the SRT edits it', async () => {
    const h = setup();
    await edit(h, { vehicleNumber: 'SNL451C' });
    await edit(h, { company: 'Typed Co' });
    await edit(h, { vehicleNumber: 'SMD6240J' });
    expect(h.result.current.state.company).toBe('Typed Co');
    expect(h.result.current.state.model).toBe('TOYOTA COROLLA');
  });

  it('changes nothing on a filed (locked) report', async () => {
    const h = setup({ locked: true, initial: { vehicleNumber: 'SNL451C' } });
    await settle();
    expect(h.result.current.state).toMatchObject({ model: '', company: '', workshop: '' });
  });

  it('fills only the model offline, from the cached fleet snapshot', async () => {
    const h = setup({
      online: false,
      cached: (p) => (p === 'SNL451C' ? { vehicleNumber: 'SNL451C', vehicleModel: 'BMW 318I LCI ALED' } : undefined),
    });
    await edit(h, { vehicleNumber: 'SNL451C' });
    expect(m.get).not.toHaveBeenCalled();
    expect(h.result.current.state).toMatchObject({ model: 'BMW 318I LCI ALED', company: '', workshop: '' });
    expect(h.result.current.plateFound).toBe(true);
    expect(h.result.current.workshopInfo).toBeNull();
  });

  it('returns the replacement plate model while a replacement is needed', async () => {
    const h = setup();
    await edit(h, { replacementNeeded: true, replacementVehicle: 'SKR5600K' });
    expect(h.result.current.replacementModel).toBe('BMW 330I');
    await edit(h, { replacementVehicle: 'ZZZ9999Z' });
    expect(h.result.current.replacementModel).toBeNull();
    await edit(h, { replacementVehicle: 'SKR5600K', replacementNeeded: false });
    expect(h.result.current.replacementModel).toBeNull();
  });
});
