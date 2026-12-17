// @vitest-environment jsdom
/**
 * Repeat Jobs × Master contracts. A repeated job keeps the source's charges
 * exactly (no re-pricing). These tests check that Edit Charges, which looks the
 * Master contract up by the copy's OWN pickup date, prices each copy from the
 * contract window its date falls in — and flags a copy whose copied charges
 * came from a different window, so the CCE can Recalculate.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JobChargesPanel, { type JobFareFacts } from './JobChargesPanel';
import { emptyAccountMasterRateValues } from '@/lib/limousineAccountRates';
import { emptyRateValues } from '@/lib/limousineRates';
import { noAdditionalItems } from '@/lib/limousineTrip';

const ACCOUNT = '11111111-2222-4333-8444-555555555555';
const VEHICLE = 'S-Class';
/** Contract window, inclusive both ends (as the server's master-rates?date= lookup). */
const WINDOW = { from: '2026-12-01', to: '2026-12-31' };
const GENERAL_TRANSFER = '100.00';
const CONTRACT_TRANSFER = '80.00';

/** The same test as GET /api/limousine/accounts/[id]/master-rates?date=:
 *  effective_from <= date AND (effective_to IS NULL OR effective_to >= date). */
const inWindow = (date: string) => WINDOW.from <= date && date <= WINDOW.to;

let savedLines: { chargeType: string; description: string; amount: string }[] = [];
const ok = (data: unknown) => ({ ok: true, json: async () => ({ success: true, data }) });

function stubApi() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url, 'http://test');
    if (u.pathname === '/api/limousine/rates') return ok([{ vehicleType: VEHICLE, values: { ...emptyRateValues(), transferRate: GENERAL_TRANSFER } }]);
    if (u.pathname === `/api/limousine/accounts/${ACCOUNT}/master-rates`) {
      const date = u.searchParams.get('date')!;
      return ok(inWindow(date) ? {
        ...emptyAccountMasterRateValues(), id: 'period-1', effectiveFrom: WINDOW.from, effectiveTo: WINDOW.to, updatedAt: '2026-11-01T00:00:00Z',
        standard: [{ vehicleType: VEHICLE, values: { ...emptyRateValues(), transferRate: CONTRACT_TRANSFER } }],
      } : null);
    }
    if (u.pathname === '/api/limousine/general-rates') return ok({ malaysia: emptyAccountMasterRateValues().malaysia, chauffeur: emptyAccountMasterRateValues().chauffeur });
    if (u.pathname === '/api/limousine/additional-charges') return ok([]);
    if (u.pathname.endsWith('/charges')) return ok({ lines: savedLines, cancellation: null });
    throw new Error(`Unexpected fetch ${url}`);
  }));
}

/** A repeated Transfer for the account, on `pickupDate`. */
const copyOn = (pickupDate: string): JobFareFacts => ({
  serviceType: 'TRANSFER', accountId: ACCOUNT, vehicleType: VEHICLE, pickupDate, pickupTime: '09:00',
  dropoffDate: null, dropoffTime: null, items: noAdditionalItems, peakEvent: false,
  pickups: [{ locationType: 'NON_AIRPORT', detail: 'Hotel A' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Office B' }],
});

function renderCopy(pickupDate: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><JobChargesPanel jobId={`copy-${pickupDate}`} fare={copyOn(pickupDate)} /></QueryClientProvider>);
}
const status = async () => (await screen.findByText(/Calculated from the|don’t match/)).closest('p')!.textContent!;

beforeEach(stubApi);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Repeat Jobs — copied charges vs Master contract windows', () => {
  describe('source priced INSIDE the contract window (S$80 + a manual S$5 parking line copied)', () => {
    beforeEach(() => {
      savedLines = [
        { chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: CONTRACT_TRANSFER },
        { chargeType: 'PARKING', description: 'Car park', amount: '5.00' },
      ];
    });

    it.each(['2026-12-01', '2026-12-15', '2026-12-31'])('copy on %s (inside, boundaries inclusive) — contract rate, charges match', async (date) => {
      renderCopy(date);
      const text = await status();
      expect(text).toContain('Calculated from the S-Class rates: SGD 80.00');
      expect(text).not.toContain('don’t match');
      // The copied lines are kept exactly, manual parking included.
      expect((screen.getAllByLabelText(/Amount/i) as HTMLInputElement[]).map((i) => i.value)).toEqual(['80.00', '5.00']);
    });

    it.each(['2026-11-30', '2027-01-01'])('copy on %s (outside) — keeps S$80, flagged against the general S$100', async (date) => {
      renderCopy(date);
      const text = await status();
      expect(text).toContain('don’t match the current calculation from the S-Class rates (SGD 100.00)');
      expect((screen.getAllByLabelText(/Amount/i) as HTMLInputElement[]).map((i) => i.value)).toEqual(['80.00', '5.00']);
      expect(screen.getByRole('button', { name: 'Recalculate' })).toBeTruthy();
    });
  });

  describe('source priced OUTSIDE the window (general S$100)', () => {
    beforeEach(() => { savedLines = [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: GENERAL_TRANSFER }]; });

    it('copy outside the window — general rate, charges match', async () => {
      renderCopy('2027-02-10');
      const text = await status();
      expect(text).toContain('Calculated from the S-Class rates: SGD 100.00');
      expect(text).not.toContain('don’t match');
    });

    it('copy inside the window — keeps S$100, flagged against the contract S$80', async () => {
      renderCopy('2026-12-10');
      expect(await status()).toContain('don’t match the current calculation from the S-Class rates (SGD 80.00)');
    });
  });
});

describe('the Master contract line under the calculation', () => {
  beforeEach(() => { savedLines = []; });
  const contractLine = async () => (await screen.findByTestId('lj-master-contract-line')).textContent;

  it.each(['2026-12-01', '2026-12-31'])('job on %s (inside the window) names the contract in use by its period', async (date) => {
    renderCopy(date);
    expect(await contractLine()).toBe('Master contract in use: 01-12-2026 – 31-12-2026');
  });

  it.each(['2026-11-30', '2027-01-01'])('job on %s (outside) — no Master contract, standard rates', async (date) => {
    renderCopy(date);
    expect(await contractLine()).toBe('No Master contract — standard rates applied.');
  });

  it('a job with no linked account — standard rates', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><JobChargesPanel jobId="no-account" fare={{ ...copyOn('2026-12-10')!, accountId: undefined }} /></QueryClientProvider>);
    expect(await contractLine()).toBe('No Master contract — standard rates applied.');
  });
});
