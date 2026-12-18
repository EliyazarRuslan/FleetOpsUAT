// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ replace: vi.fn(), back: vi.fn(), params: new URLSearchParams() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, back: nav.back, push: vi.fn() }),
  useSearchParams: () => nav.params,
}));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/mobile/client')>()),
  mobileApi: { post: vi.fn() },
  getMobileToken: vi.fn(() => null),
}));
vi.mock('@/lib/mobile/receiptStore', () => ({ showReceipt: vi.fn() }));
vi.mock('@/components/mobile/MobilePhotoPicker', () => ({ default: () => null }));

import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { showReceipt } from '@/lib/mobile/receiptStore';
import RentalForm from './RentalForm';

const BLOCK = 'SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed. Ask the office to finish the pre-open QC.';
const post = () => vi.mocked(mobileApi.post);

function renderForm(params = '') {
  nav.params = new URLSearchParams(params);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RentalForm mode="check-out" /></QueryClientProvider>);
}

async function confirm(label = 'Confirm hand-out') {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })); });
}

function typePlate(plate: string) {
  fireEvent.change(screen.getByLabelText(/Vehicle No\./), { target: { value: plate } });
}

afterEach(cleanup);
beforeEach(() => {
  post().mockReset();
  nav.replace.mockReset();
  vi.mocked(showReceipt).mockReset();
});

describe('RentalForm hand-out — pre-open guard', () => {
  it('a pre-open 409 shows the blocked card and does not leave the form', async () => {
    post().mockRejectedValueOnce(new MobileApiError(BLOCK, 409, 'PREOPEN_REQUIRED'));
    renderForm();
    typePlate('SBA1234A');
    await confirm();
    const card = screen.getByRole('alert');
    expect(card).toHaveTextContent('Pre-open QC not signed off');
    expect(card).toHaveTextContent('POC-2026-00012');
    expect(card).toHaveTextContent('Do not hand this vehicle out. Call the office before you continue.');
    expect(nav.replace).not.toHaveBeenCalled();
    expect(showReceipt).not.toHaveBeenCalled();
  });

  it('a vehicle change clears the block; so does the next submit', async () => {
    post().mockRejectedValueOnce(new MobileApiError(BLOCK, 409, 'PREOPEN_REQUIRED'));
    renderForm();
    typePlate('SBA1234A');
    await confirm();
    expect(screen.getByText('Pre-open QC not signed off')).toBeInTheDocument();
    typePlate('SBA9999Z');
    expect(screen.queryByText('Pre-open QC not signed off')).toBeNull();

    post().mockRejectedValueOnce(new MobileApiError(BLOCK, 409, 'PREOPEN_REQUIRED'));
    await confirm();
    post().mockResolvedValueOnce({ eventId: 'e1' });
    await confirm();
    expect(screen.queryByText('Pre-open QC not signed off')).toBeNull();
    expect(nav.replace).toHaveBeenCalledWith('/m/rentals');
  });

  it('warn mode keeps the CCR on the form with the inline notice; Continue leaves and shows the receipt', async () => {
    post().mockResolvedValueOnce({
      eventId: 'e1',
      preOpenWarning: { plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null },
    });
    renderForm('vehicle=SBA1234A&jobId=job-1&detailNo=D-1');
    await confirm();
    const notice = screen.getByText(/Handed over without QC sign-off/);
    expect(notice).toHaveTextContent('SBA1234A has no pre-open check. Handed over without QC sign-off — the office has been told.');
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirm hand-out' })).toBeNull();

    // The hand-out is recorded: a stray form submit cannot post it twice.
    await act(async () => { fireEvent.submit(document.querySelector('form') as HTMLFormElement); });
    expect(post()).toHaveBeenCalledTimes(1);

    await confirm('Continue');
    expect(showReceipt).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith('/m/rentals?jobId=job-1');
  });

  it('flag off (no pre-open in the response): receipt and navigation exactly as before', async () => {
    post().mockResolvedValueOnce({ eventId: 'e1' });
    renderForm('vehicle=SBA1234A&jobId=job-1');
    await confirm();
    expect(post()).toHaveBeenCalledWith('/api/mobile/rentals/check-out', expect.objectContaining({
      vehicleNumber: 'SBA1234A', bookingId: 'job-1',
    }));
    const body = post().mock.calls[0][1] as Record<string, unknown>;
    expect(Object.keys(body).some((k) => k.toLowerCase().includes('preopen'))).toBe(false);
    expect(showReceipt).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith('/m/rentals?jobId=job-1');
    expect(screen.queryByText(/without QC sign-off/)).toBeNull();
  });

  it('the accident-hold card is unchanged', async () => {
    post().mockRejectedValueOnce(new MobileApiError('SBA1234A is on accident hold: case ACC-2026-00001 is Towed.', 409, 'ACCIDENT_HOLD'));
    renderForm();
    typePlate('SBA1234A');
    await confirm();
    expect(screen.getByRole('alert')).toHaveTextContent('Vehicle on accident hold');
    expect(screen.queryByText('Pre-open QC not signed off')).toBeNull();
  });

  it('any other error stays the generic form error', async () => {
    post().mockRejectedValueOnce(new MobileApiError('Vehicle not found', 404, 'NOT_FOUND'));
    renderForm();
    typePlate('SBA1234A');
    await confirm();
    expect(screen.getByRole('alert')).toHaveTextContent('Vehicle not found');
    expect(screen.queryByText('Pre-open QC not signed off')).toBeNull();
  });
});
