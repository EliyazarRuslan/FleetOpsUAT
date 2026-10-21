/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import CustomerCopyStep from './CustomerCopyStep';
import { canSend, emailErrors, recipients, sendErrorMessage, sentLine } from './customerCopyModel';
import { canShareFile, shareOrDownload } from './sharePdf';

const post = vi.fn();
const get = vi.fn();
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
  getMobileToken: () => 'tok',
}));

const prefill = (email: string | null) => ({ sections: [{ sectionKey: 'open', vehicle: 'PRIMARY', customerEmail: email }] });

function renderStep(props: Partial<Parameters<typeof CustomerCopyStep>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CustomerCopyStep voucherId={42} voucherNo="VF-000042" {...props} />
    </QueryClientProvider>,
  );
}

const setOnline = (v: boolean) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });

beforeEach(() => {
  setOnline(true);
  get.mockResolvedValue(prefill('lim@acme.sg'));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('customerCopyModel', () => {
  it('validates the list', () => {
    expect(emailErrors([''])).toEqual(['Enter the customer’s email.']);
    expect(emailErrors(['a@x.sg', 'nope', ''])).toEqual(['', 'That doesn’t look like an email address.', '']);
    expect(emailErrors(['a@x.sg', 'A@x.sg'])[1]).toBe('Already in the list.');
    expect(recipients([' A@x.sg ', '', 'b@y.sg'])).toEqual(['a@x.sg', 'b@y.sg']);
    expect(canSend(['a@x.sg', 'bad'])).toBe(false);
  });
  it('maps server refusals and formats the sent line', () => {
    expect(sendErrorMessage(409)).toBe('Finish and sign the voucher first.');
    expect(sendErrorMessage(429)).toMatch(/Too many sends/);
    expect(sendErrorMessage(503)).toMatch(/use Share/);
    expect(sendErrorMessage(413)).toMatch(/too large/);
    expect(sentLine(['a@x.sg'], '2026-10-21T06:05:00Z')).toBe('Sent to a@x.sg at 14:05');
    expect(sentLine(['a@x.sg', 'b@y.sg'], null)).toBe('Sent to a@x.sg and 1 more');
  });
});

describe('CustomerCopyStep', () => {
  it('prefills the customer email and sends', async () => {
    post.mockResolvedValue({ sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' });
    renderStep();
    await waitFor(() => expect(screen.getByLabelText('Customer email')).toHaveValue('lim@acme.sg'));
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));
    await screen.findByText('Sent to lim@acme.sg at 14:05');
    expect(post).toHaveBeenCalledWith('/api/mobile/voucher-forms/42/send', { to: ['lim@acme.sg'] });
  });

  it('adds up to 3 addresses and validates inline before sending', async () => {
    get.mockResolvedValue(prefill(null));
    renderStep();
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));
    expect(await screen.findByText('Enter the customer’s email.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Customer email'), { target: { value: 'a@x.sg' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Add another' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add another' }));
    expect(screen.queryByRole('button', { name: '+ Add another' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Also send to (2)'), { target: { value: 'bad' } });
    expect(screen.getByText('That doesn’t look like an email address.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove address 2' }));
    expect(screen.queryByText('That doesn’t look like an email address.')).toBeNull();
  });

  it.each([
    [409, 'Finish and sign the voucher first.'],
    [429, 'Too many sends — try again later.'],
    [503, 'Email isn’t set up — use Share instead.'],
    [413, 'The PDF is too large to email — use Share instead.'],
  ])('shows the %i refusal in plain words', async (status, message) => {
    post.mockRejectedValue(new MobileApiError('x', status));
    renderStep();
    await waitFor(() => expect(screen.getByLabelText('Customer email')).toHaveValue('lim@acme.sg'));
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('offline: Send is disabled and says why', () => {
    setOnline(false);
    renderStep();
    expect(screen.getByRole('button', { name: 'Send when back online' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Share PDF/ })).toBeEnabled();
  });

  it('reopening a sent voucher shows the sent state; Send again reopens the form', () => {
    renderStep({ initialSent: { sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' } });
    expect(screen.getByText('Sent to lim@acme.sg at 14:05')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send email' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send again' }));
    expect(screen.getByRole('button', { name: 'Send email' })).toBeInTheDocument();
  });

  it('skip records a reason (UI only) and can be undone', () => {
    renderStep();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Customer declined' }));
    expect(screen.getByText('Not sent — customer declined.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send anyway' }));
    expect(screen.getByRole('button', { name: 'Send email' })).toBeInTheDocument();
  });
});

describe('sharePdf', () => {
  const file = new File(['%PDF'], 'VF-000042.pdf', { type: 'application/pdf' });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });

  it('uses the share sheet when files can be shared', async () => {
    const share = vi.fn(async () => undefined);
    Object.assign(navigator, { share, canShare: () => true });
    expect(canShareFile(file)).toBe(true);
    await expect(shareOrDownload(file, 'VF-000042')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({ files: [file], title: 'VF-000042' });
    share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    await expect(shareOrDownload(file, 'VF-000042')).resolves.toBe('cancelled');
  });

  it('falls back to a download where sharing files is unsupported', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    expect(canShareFile(file)).toBe(false);
    await expect(shareOrDownload(file, 'VF-000042')).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalled();
  });

  it('the step tells the CCR when it downloaded instead', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    globalThis.fetch = vi.fn(async () => new Response(new Blob(['%PDF']), { status: 200 })) as typeof fetch;
    renderStep();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Share PDF/ }));
    });
    expect(await screen.findByText(/PDF was downloaded instead/)).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/mobile/voucher-forms/42/pdf', { headers: { Authorization: 'Bearer tok' } });
  });
});
