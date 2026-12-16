// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DamageRatesSection from './DamageRatesSection';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const RATES = [
  { code: 'BODY_SCRATCH_ASIAN', category: 'BODYWORK', priceTable: 'ASIAN', label: 'Scratch repair', unit: 'PANEL', rate: 225, sort: 10, active: true },
  { code: 'CLEANING', category: 'CLEANING', priceTable: 'ANY', label: 'Cleaning', unit: 'FLAT', rate: null, sort: 170, active: true },
];

function mockFetch() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const code = url.split('/').pop();
      const row = RATES.find((r) => r.code === code)!;
      return { ok: true, json: async () => ({ success: true, data: { ...row, ...JSON.parse(String(init.body)) } }) };
    }
    return { ok: true, json: async () => ({ success: true, data: { rates: RATES, gstRate: 0.09, priceNeededManagerThreshold: 300 } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const renderSection = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DamageRatesSection /></QueryClientProvider>);
};
const patchBodies = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([, i]) => i?.method === 'PATCH').map(([url, i]) => [url, JSON.parse(String(i?.body))]);

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true'));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('DamageRatesSection', () => {
  it('renders nothing while the flag is off', () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', '');
    const fetchMock = mockFetch();
    const { container } = renderSection();
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('groups rows by category, shows GST and flags unpriced rows', async () => {
    mockFetch();
    renderSection();
    expect(await screen.findByRole('heading', { name: 'Bodywork' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cleaning' })).toBeInTheDocument();
    expect(screen.getByText(/Prices are before GST; settlements add GST at 9%/)).toBeInTheDocument();
    // D2: the "price needed" manager threshold is shown read-only beside GST.
    expect(screen.getByText(/Pricing a .Price needed. line above SGD 300 needs a manager/)).toBeInTheDocument();
    const cleaning = screen.getByRole('textbox', { name: 'Rate for Cleaning' }).closest('tr')!;
    expect(within(cleaning).getByText('Price needed')).toBeInTheDocument();
    const scratch = screen.getByRole('textbox', { name: 'Rate for Scratch repair' }).closest('tr')!;
    expect(within(scratch).queryByText('Price needed')).toBeNull();
    expect(within(scratch).getByText('Japanese / Asian')).toBeInTheDocument();
  });

  it('edits a rate and saves it', async () => {
    const fetchMock = mockFetch();
    renderSection();
    const input = await screen.findByRole('textbox', { name: 'Rate for Cleaning' });
    const save = screen.getByRole('button', { name: 'Save rate for Cleaning' });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: '1.234' } });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.click(save);
    await waitFor(() => expect(patchBodies(fetchMock)).toEqual([['/api/settings/damage-rates/CLEANING', { rate: 40, active: true }]]));
    await waitFor(() => expect(within(input.closest('tr')!).queryByText('Price needed')).toBeNull());
  });

  it('blanking a priced rate asks first, then saves it as price needed', async () => {
    const fetchMock = mockFetch();
    renderSection();
    const input = await screen.findByRole('textbox', { name: 'Rate for Scratch repair' });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rate for Scratch repair' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Clear price' }));
    await waitFor(() => expect(patchBodies(fetchMock)).toEqual([['/api/settings/damage-rates/BODY_SCRATCH_ASIAN', { rate: null, active: true }]]));
    expect(await within(input.closest('tr')!).findByText('Price needed')).toBeInTheDocument();
  });

  it('toggles a row inactive', async () => {
    const fetchMock = mockFetch();
    renderSection();
    fireEvent.click(await screen.findByRole('switch', { name: 'Cleaning active' }));
    await waitFor(() => expect(patchBodies(fetchMock)).toEqual([['/api/settings/damage-rates/CLEANING', { rate: null, active: false }]]));
  });
});
