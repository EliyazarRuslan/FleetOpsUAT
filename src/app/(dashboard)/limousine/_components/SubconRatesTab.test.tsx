// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyAccountMasterRateValues } from '@/lib/limousineAccountRates';
import { emptySubconRowValues } from '@/lib/limousineSubconRates';
import SubconRatesTab from './SubconRatesTab';

const { malaysia, chauffeur } = emptyAccountMasterRateValues();
const sheet = {
  standard: [{ vehicleType: 'E-Class', values: { ...emptySubconRowValues(), arrivalRate: '65.00', minDisposalHours: '3' } }],
  peak: [],
  malaysia: { ...malaysia, JOHOR_BAHRU: { minHours: '5', rate: '85.00' } },
  peakMalaysia: malaysia,
  chauffeur: { ...chauffeur, CHAUFFEUR_DAY: '35.00' },
};
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.method === 'PUT' ? null
      : url === '/api/limousine/subcons' ? [{ id: 'top', name: 'Top Limo' }]
      : url.startsWith('/api/limousine/options') ? [{ id: 'v1', name: 'E-Class' }]
      : { id: 'top', name: 'Top Limo', rates: sheet };
    return new Response(JSON.stringify({ success: true, data: body }));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const renderTab = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SubconRatesTab /></QueryClientProvider>,
);

describe('SubconRatesTab', () => {
  it('shows the rates read-only, like General Rates, until Edit Charges', async () => {
    renderTab();
    const row = (await screen.findByRole('rowheader', { name: 'E-Class' })).closest('tr')!;
    expect(within(row).getByText('SGD 65')).toBeTruthy();
    expect(within(row).getByText('3 hrs')).toBeTruthy();
    expect(screen.queryByLabelText('Normal Period E-Class — Arrival')).toBeNull();
    expect(screen.getByText('SGD 85')).toBeTruthy();
    expect(screen.getByText('5 hrs')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Charges' }));
    expect((screen.getByLabelText('Normal Period E-Class — Arrival') as HTMLInputElement).value).toBe('65.00');
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true);
  });

  it('saves the edited sheet and returns to the read-only table', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Charges' }));
    fireEvent.change(screen.getByLabelText('Normal Period E-Class — Departure'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Top Limo rates saved.')).toBeTruthy();
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!;
    const { rates } = JSON.parse((put[1] as RequestInit).body as string);
    expect(rates.standard[0].values).toMatchObject({ arrivalRate: '65.00', departureRate: '60' });
    expect(screen.getByRole('button', { name: 'Edit Charges' })).toBeTruthy();
  });

  it('has a Chauffeur Hourly Rates table per subcon, saved with the sheet', async () => {
    renderTab();
    const table = (await screen.findByRole('heading', { name: 'Chauffeur Hourly Rates' })).parentElement!.querySelector('table')!;
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['0700 – 2259hrs', '2300 – 0659hrs', 'Weekends & Public Holidays']);
    expect(within(table).getByText('SGD 35 / hour')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Charges' }));
    fireEvent.change(screen.getByLabelText('Chauffeur 2300 – 0659hrs (SGD per hour)'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Chauffeur Weekends & Public Holidays (SGD per hour)'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Top Limo rates saved.')).toBeTruthy();
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!;
    expect(JSON.parse((put[1] as RequestInit).body as string).rates.chauffeur).toEqual({ CHAUFFEUR_DAY: '35.00', CHAUFFEUR_NIGHT: '40', CHAUFFEUR_WEEKEND_PH: '45' });
  });
});
