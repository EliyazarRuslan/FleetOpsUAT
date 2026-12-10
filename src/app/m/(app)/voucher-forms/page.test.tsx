/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';

const m = vi.hoisted(() => ({
  push: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  jobs: [] as unknown[],
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push, back: vi.fn() }) }));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => ({ user: { fullName: 'Tan Ah Kow' } }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: [], online: true, pending: 0, failed: 0, storageError: false }) }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => true }));

import VoucherFormsPage from './page';

function job(over: Partial<DetailingCard> = {}): DetailingCard {
  return {
    type: 'DETAILING', category: 'DETAILING', id: 'job-1', dispatchId: 'd-1', detailNo: 'D-1',
    vehicleNumber: 'SNB1234A', vehicleModel: 'Toyota Corolla', company: 'Acme', vehicleType: 'SEDAN',
    replacementVehicle: null, replacementVehicleModel: null, ...over,
  } as DetailingCard;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <VoucherFormsPage />
    </QueryClientProvider>,
  );
}

const postedType = () => (m.post.mock.calls[0][1] as { voucherType: string }).voucherType;

/** Rentals ask Open or Close first; `leg` answers it (Close also types the plate). */
async function pickForm(label: string, leg: 'open' | 'close' = 'open', plate = 'SBA1234A') {
  fireEvent.click(screen.getByRole('button', { name: 'New voucher' }));
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
  if (label !== 'Vehicle Exchange') {
    if (leg === 'open') {
      fireEvent.click(screen.getByRole('button', { name: 'Open rental' }));
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Close rental' }));
      fireEvent.change(screen.getByLabelText(/Car coming back/), { target: { value: plate } });
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    }
  }
  return screen.findByRole('dialog', { name: 'Select a job for this voucher' });
}

async function pickJob(sheet: HTMLElement, name: RegExp) {
  const button = await within(sheet).findByRole('button', { name });
  await act(async () => {
    fireEvent.click(button);
  });
}

beforeEach(() => {
  m.jobs = [job()];
  m.get.mockImplementation(async (url: string) => (url === '/api/mobile/assignments' ? m.jobs : []));
  m.post.mockResolvedValue({ id: 99 });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('A — three forms in the picker', () => {
  it('offers exactly Short-Term Rental, Long-Term Rental and Vehicle Exchange, in that order', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'New voucher' }));
    const list = screen.getByRole('list', { name: 'Voucher forms' });
    const entries = within(list).getAllByRole('button');
    expect(entries).toHaveLength(3);
    ['Short-Term Rental', 'Long-Term Rental', 'Vehicle Exchange'].forEach((label, i) => {
      expect(entries[i]).toHaveAccessibleName(new RegExp(`^${label}`));
    });
    expect(screen.queryByText(/Passenger Vehicle|Commercial Vehicle/)).toBeNull();
  });

  it('a job whose vehicle is a passenger car creates the passenger form without asking', async () => {
    renderPage();
    await pickJob(await pickForm('Long-Term Rental'), /^SNB1234A/);
    expect(postedType()).toBe('rental-lt-open-passenger');
    expect(screen.queryByRole('heading', { name: 'Passenger or commercial?' })).toBeNull();
    expect(m.push).toHaveBeenCalledWith(expect.stringContaining('99'));
  });

  it('a job whose vehicle is a van creates the commercial twin', async () => {
    m.jobs = [job({ vehicleType: 'PANEL VAN' })];
    renderPage();
    await pickJob(await pickForm('Long-Term Rental'), /^SNB1234A/);
    expect(postedType()).toBe('rental-lt-open-commercial');
  });

  it('a job whose vehicle type is unknown asks once, and the answer decides the form', async () => {
    m.jobs = [job({ vehicleType: null })];
    renderPage();
    await pickJob(await pickForm('Vehicle Exchange'), /^SNB1234A/);
    expect(m.post).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Passenger or commercial?' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Commercial' }));
    });
    expect(postedType()).toBe('exchange-commercial');
    expect((m.post.mock.calls[0][1] as { jobId?: string }).jobId).toBe('job-1');
  });

  it('no job (manual) asks too — never a silent guess', async () => {
    renderPage();
    await pickJob(await pickForm('Short-Term Rental'), /^No job — fill manually/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Passenger' }));
    });
    expect(postedType()).toBe('rental-st-open-passenger');
  });

  it('Back from the question returns to the three forms without creating anything', async () => {
    renderPage();
    await pickJob(await pickForm('Short-Term Rental'), /^No job — fill manually/);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the forms' }));
    expect(screen.getByRole('list', { name: 'Voucher forms' })).toBeInTheDocument();
    expect(m.post).not.toHaveBeenCalled();
  });

  it('a create that fails shows the reason on the question and lets the CCR try again', async () => {
    m.post.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    await pickJob(await pickForm('Short-Term Rental'), /^No job — fill manually/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Commercial' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not start the voucher. Try again.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Commercial' }));
    });
    expect(m.post).toHaveBeenCalledTimes(2);
  });
});

describe('B — Open or Close for a rental', () => {
  it('Short-Term and Long-Term ask Open rental or Close rental before the job; the exchange does not', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'New voucher' }));
    fireEvent.click(screen.getByRole('button', { name: /^Long-Term Rental/ }));
    expect(screen.getByRole('button', { name: 'Open rental' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close rental' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Select a job for this voucher' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the forms' }));
    fireEvent.click(screen.getByRole('button', { name: /^Vehicle Exchange/ }));
    expect(screen.queryByRole('button', { name: 'Open rental' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Select a job for this voucher' })).toBeInTheDocument();
  });

  it('Close rental disables Continue until a whole plate is typed, and never commits on blur', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'New voucher' }));
    fireEvent.click(screen.getByRole('button', { name: /^Short-Term Rental/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close rental' }));
    const input = screen.getByLabelText(/Car coming back/);
    const go = screen.getByRole('button', { name: 'Continue' });
    expect(go).toBeDisabled();
    fireEvent.change(input, { target: { value: 'SBA12' } });
    fireEvent.blur(input);
    expect(go).toBeEnabled();
    fireEvent.change(input, { target: { value: 'SBA' } });
    expect(go).toBeDisabled();
    fireEvent.change(input, { target: { value: '1234' } });
    expect(go).toBeDisabled();
    fireEvent.blur(input);
    expect(screen.queryByRole('dialog', { name: 'Select a job for this voucher' })).toBeNull();
    fireEvent.change(input, { target: { value: 'sba 1234 a' } });
    expect(go).toBeEnabled();
  });

  it('Close accepts a hyphenated plate and posts it normalised (I2)', async () => {
    renderPage();
    await pickJob(await pickForm('Short-Term Rental', 'close', 'sba-5678k'), /^No job — fill manually/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Passenger' }));
    });
    expect((m.post.mock.calls[0][1] as { vehicleNumber?: string }).vehicleNumber).toBe('SBA5678K');
  });

  it('Close creates the Close template for the typed plate (not the job’s car)', async () => {
    renderPage();
    await pickJob(await pickForm('Short-Term Rental', 'close', 'sba 5678 k'), /^No job — fill manually/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Passenger' }));
    });
    expect(postedType()).toBe('rental-st-close-passenger');
    expect((m.post.mock.calls[0][1] as { vehicleNumber?: string }).vehicleNumber).toBe('SBA5678K');
  });

  it('Close with a job still asks the class — the job’s car is not the car coming back', async () => {
    renderPage();
    await pickJob(await pickForm('Long-Term Rental', 'close', 'SBA5678K'), /^SNB1234A/);
    expect(m.post).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Commercial' }));
    });
    const body = m.post.mock.calls[0][1] as { voucherType: string; vehicleNumber: string; jobId: string };
    expect(body.voucherType).toBe('rental-lt-close-commercial');
    expect(body.vehicleNumber).toBe('SBA5678K');
    expect(body.jobId).toBe('job-1');
  });

  it('Open creates the Open template as before', async () => {
    renderPage();
    await pickJob(await pickForm('Short-Term Rental'), /^SNB1234A/);
    expect(postedType()).toBe('rental-st-open-passenger');
  });

  it('an unsigned-Open refusal shows the server’s sentence on the question', async () => {
    const { MobileApiError } = await import('@/lib/mobile/client');
    const text = "Open voucher VF-000012 for SBA5678K isn't signed yet. Ask the office to void it if it was abandoned.";
    m.post.mockRejectedValueOnce(new MobileApiError(text, 409, 'OPEN_VOUCHER_UNSIGNED'));
    renderPage();
    await pickJob(await pickForm('Short-Term Rental', 'close', 'SBA5678K'), /^No job — fill manually/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Passenger' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(m.push).not.toHaveBeenCalled();
  });
});
