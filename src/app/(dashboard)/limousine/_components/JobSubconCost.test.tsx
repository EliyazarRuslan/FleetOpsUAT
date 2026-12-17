// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChargeLine } from '@/lib/limousineCharges';
import JobSubconCost from './JobSubconCost';

const savedCost = { subconId: 'top', subconName: 'Top Limo', lines: [{ chargeType: 'BASE_FARE', description: 'Transfer', amount: '50.00' }] };
const savedCharges = { lines: [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '60.00' }] };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify({
    success: true,
    data: url.endsWith('/subcon-cost') ? savedCost : savedCharges,
  }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderCost(liveLines?: ChargeLine[] | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><JobSubconCost jobId="job-1" liveLines={liveLines} /></QueryClientProvider>);
}

describe('JobSubconCost', () => {
  it('compares the saved charges when nothing is being edited', async () => {
    renderCost();
    expect((await screen.findByText('Margin percentage')).nextElementSibling!.textContent).toBe('16.7%');
  });

  it('follows the charges as edited, before they are saved', async () => {
    // Customer charge edited from S$60 to S$100 plus a S$20 parking line.
    renderCost([
      { chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '100.00' },
      { chargeType: 'OTHER', description: 'Parking', amount: '20.00' },
    ]);
    expect((await screen.findByText('Total')).nextElementSibling!.textContent).toBe('SGD 120.00');
    expect(screen.getByText('Margin').nextElementSibling!.textContent).toBe('SGD 70.00');
    // S$70 margin over the S$120 Total.
    expect(screen.getByText('Margin percentage').nextElementSibling!.textContent).toBe('58.3%');
    expect(screen.getByText('Parking').nextElementSibling!.textContent).toBe('SGD 20.00(—)');
  });
});
