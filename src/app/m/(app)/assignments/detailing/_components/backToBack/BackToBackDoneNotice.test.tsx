// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn(), push: vi.fn() }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));
vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabledInBrowserBundle: () => true }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }), usePathname: () => '/m/assignments/detailing' }));

import BackToBackDoneNotice from './BackToBackDoneNotice';

function renderNotice() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><BackToBackDoneNotice done={{ bJobId: 'job-B', plate: 'SGB2222B' }} /></QueryClientProvider>);
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('BackToBackDoneNotice', () => {
  it("B has a voucher → opens it at Customer car · In", async () => {
    m.get.mockResolvedValue({ voucher: { id: 88, voucherNo: 'VF-000088', voucherType: 'exchange-passenger', status: 'DRAFT' } });
    renderNotice();
    expect(screen.getByText('Now check Vehicle B')).toBeTruthy();
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/job-B/voucher?kind=exchange');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Vehicle B voucher' }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=88&from=job#voucher-section-cust-in'));
  });

  it("no voucher yet → opens B's job", async () => {
    m.get.mockResolvedValue({ voucher: null });
    renderNotice();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Vehicle B job' }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith('/m/assignments/detailing?id=job-B'));
  });
});
