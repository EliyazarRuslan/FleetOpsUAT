/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithVendorClient } from '../../../_components/testUtils';
import JobView from './JobView';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ME = { displayName: 'Ali', username: 'ali@shop.sg', mustChangePassword: false, vendorName: 'Ali Motors' };
const quote = (status: string) => ({
  id: 9, ref: 'Q-9', kind: 'ORIGINAL', status, statusLabel: status, revision: 1, subtotal: 100, taxAmount: 9, totalAmount: 109,
  rejectionReason: null, submittedAt: null, authorisedAt: null, estimatedReadyAt: null, draft: null,
  lines: [{ itemType: 'labor', description: 'Respray', quantity: 1, unitPrice: 100, totalPrice: 100 }],
});
const detail = (status: string) => ({
  workshopJobId: 'wj1', vehicleNumber: 'SGA1X', vehicleModel: null, jobRef: null, jobStatus: 'OPEN', ccrScope: null,
  ccrRemarks: null, photos: [], approvedSubtotal: 0, timeline: [], quotations: [quote(status)],
});

/** /me, the job and templates answer normally; quotation PATCHes follow `patch`. */
function stubApi(status: string, patch: () => Response | Promise<Response> = () => ok({})) {
  const calls: Array<{ url: string; method: string; key?: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, key: (init?.headers as Record<string, string> | undefined)?.['Idempotency-Key'] });
    if (url === '/api/vendor/auth/me') return ok(ME);
    if (url === '/api/vendor/jobs/wj1') return ok(detail(status));
    if (url === '/api/vendor/templates') return ok([]);
    return patch();
  }));
  return calls;
}
function ok(data: unknown) {
  return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
const jobFetches = (calls: Array<{ url: string }>) => calls.filter((c) => c.url === '/api/vendor/jobs/wj1').length;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
});

describe('job page freshness', () => {
  it('polls every 30 s while a quote is PENDING', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = stubApi('PENDING');
    renderWithVendorClient(<JobView id="wj1" />);
    await screen.findByRole('heading', { name: 'SGA1X' });
    const before = jobFetches(calls);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(jobFetches(calls)).toBe(before + 1);
  });

  it('does not poll once the quote is decided', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = stubApi('APPROVED');
    renderWithVendorClient(<JobView id="wj1" />);
    await screen.findByRole('heading', { name: 'SGA1X' });
    const before = jobFetches(calls);
    await act(async () => { await vi.advanceTimersByTimeAsync(90_000); });
    expect(jobFetches(calls)).toBe(before);
  });

  it('refetches on window focus even when the data is fresh', async () => {
    const calls = stubApi('APPROVED');
    renderWithVendorClient(<JobView id="wj1" />);
    await screen.findByRole('heading', { name: 'SGA1X' });
    const before = jobFetches(calls);
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(jobFetches(calls)).toBe(before + 1));
  });
});

describe('offline-safe sending', () => {
  it('keeps the form on a network failure and Retry reuses the same Idempotency-Key', async () => {
    let online = false;
    const calls = stubApi('AWAITING_VENDOR', () => {
      if (!online) throw new TypeError('Failed to fetch');
      return ok(quote('PENDING'));
    });
    renderWithVendorClient(<JobView id="wj1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Review & send/ }));
    const sheet = await screen.findByRole('dialog');
    fireEvent.change(within(sheet).getByLabelText(/Note to Goldbell/), { target: { value: 'Parts in stock' } });
    fireEvent.click(within(sheet).getByRole('button', { name: /Send quote/ }));
    expect(await within(sheet).findByText(/your changes are kept/)).toBeInTheDocument();
    expect(within(sheet).getByLabelText(/Note to Goldbell/)).toHaveValue('Parts in stock');
    online = true;
    fireEvent.click(within(sheet).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const sends = calls.filter((c) => c.method === 'PATCH');
    expect(sends).toHaveLength(2);
    expect(sends[1].key).toBe(sends[0].key);
  });
});
