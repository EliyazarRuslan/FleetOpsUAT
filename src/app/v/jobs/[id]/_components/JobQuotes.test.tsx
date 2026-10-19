/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithVendorClient } from '../../../_components/testUtils';
import type { VendorJobDetail, VendorQuotationDto } from '../../../_lib/types';
import { jobStateOf } from '../_lib/jobState';
import JobQuotes from './JobQuotes';

const { toastSuccess } = vi.hoisted(() => ({ toastSuccess: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

interface Call { method: string; url: string; body: Record<string, unknown> | null; key?: string }

function stubApi() {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null, key: headers['Idempotency-Key'] });
    const data = url === '/api/vendor/templates' ? [] : { ok: true };
    return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

const q = (over: Partial<VendorQuotationDto>): VendorQuotationDto => ({
  id: 9, ref: 'Q-9', kind: 'ORIGINAL', status: 'APPROVED', statusLabel: 'Authorised — proceed', revision: 2,
  subtotal: 500, taxAmount: 45, totalAmount: 545, rejectionReason: null, submittedAt: null, authorisedAt: '2026-10-19T03:00:00.000Z',
  estimatedReadyAt: null, draft: null,
  lines: [{ itemType: 'labor', description: 'Respray', quantity: 1, unitPrice: 500, totalPrice: 500 }], ...over,
});
const job = (quotations: VendorQuotationDto[], over: Partial<VendorJobDetail> = {}): VendorJobDetail => ({
  workshopJobId: 'wj1', vehicleNumber: 'SGA1X', vehicleModel: null, jobRef: null, jobStatus: 'OPEN', ccrScope: null, ccrRemarks: null,
  photos: [], quotations, approvedSubtotal: 500, timeline: [], ...over,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastSuccess.mockReset();
});

describe('job state', () => {
  it('derives sections and the Ready-to-Return block', () => {
    const supp = q({ id: 10, kind: 'SUPPLEMENTARY', status: 'PENDING' });
    const s = jobStateOf(job([q({}), supp]));
    expect(s.original?.id).toBe(9);
    expect(s.supplementary?.id).toBe(10);
    expect(s.readyBlockedReason).toBe('Waiting for approval of the additional quote');
    expect(s.canAddSupplementary).toBe(false);
    expect(jobStateOf(job([q({})])).canAddSupplementary).toBe(true);
    const done = jobStateOf(job([q({})], { timeline: [{ at: '2026-10-20T01:00:00.000Z', kind: 'READY_RETURN', actor: null, note: null, revision: null }] }));
    expect(done).toMatchObject({ completed: true, canAddSupplementary: false, readyAt: '2026-10-20T01:00:00.000Z' });
  });
});

describe('authorised job', () => {
  it('saves an estimated ready date with the quote revision', async () => {
    const calls = stubApi();
    renderWithVendorClient(<JobQuotes jobId="wj1" job={job([q({})])} />);
    expect(screen.getByRole('heading', { name: 'Authorised — you may proceed' })).toBeInTheDocument();
    const date = screen.getByLabelText(/Estimated ready date/);
    expect(date).toHaveAttribute('min');
    expect(date).toHaveAttribute('max');
    fireEvent.change(date, { target: { value: '2099-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save date' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: '/api/vendor/quotations/9/estimated-ready', body: { estimatedReadyAt: '2099-01-01', expectedRevision: 2 },
    });
  });

  it('shows a saved date as an SGT calendar day', () => {
    stubApi();
    renderWithVendorClient(<JobQuotes jobId="wj1" job={job([q({ estimatedReadyAt: '2026-10-24T16:00:00.000Z' })])} />);
    expect(screen.getByLabelText(/Estimated ready date/)).toHaveValue('2026-10-25');
  });

  it('marks Ready to Return only after both ticks, with an Idempotency-Key', async () => {
    const calls = stubApi();
    renderWithVendorClient(<JobQuotes jobId="wj1" job={job([q({})])} />);
    fireEvent.click(screen.getByRole('button', { name: /Ready to Return/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Ready to Return' });
    const confirm = within(sheet).getByRole('button', { name: /Confirm Ready to Return/ });
    expect(confirm).toBeDisabled();
    fireEvent.click(within(sheet).getByLabelText('Repair work is complete'));
    expect(confirm).toBeDisabled();
    fireEvent.click(within(sheet).getByLabelText('Vehicle is ready for collection'));
    fireEvent.change(within(sheet).getByLabelText(/Note/), { target: { value: 'Keys at counter' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Goldbell's traffic team has been notified"));
    const post = calls.find((c) => c.url === '/api/vendor/jobs/wj1/ready-return');
    expect(post).toMatchObject({ method: 'POST', body: { note: 'Keys at counter' } });
    expect(post?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('blocks Ready to Return while an additional quote is pending', () => {
    stubApi();
    renderWithVendorClient(<JobQuotes jobId="wj1" job={job([q({}), q({ id: 10, kind: 'SUPPLEMENTARY', status: 'PENDING', statusLabel: 'Waiting for approval' })])} />);
    const btn = screen.getByRole('button', { name: /Ready to Return/ });
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).toHaveAccessibleDescription('Waiting for approval of the additional quote');
    fireEvent.click(btn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Additional quote' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add an additional quote/ })).not.toBeInTheDocument();
  });

  it('sends an additional quote to the supplementary endpoint', async () => {
    const calls = stubApi();
    renderWithVendorClient(<JobQuotes jobId="wj1" job={job([q({})])} />);
    fireEvent.click(screen.getByRole('button', { name: /Add an additional quote/ }));
    expect(screen.getByRole('heading', { name: 'Write an additional quote' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Line 1 description'), { target: { value: 'Brake pads' } });
    fireEvent.change(screen.getByLabelText('Line 1 unit price'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /Review additional quote/ }));
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /Send additional quote/ }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Additional quote sent to Goldbell'));
    const post = calls.find((c) => c.url === '/api/vendor/jobs/wj1/supplementary');
    expect(post).toMatchObject({ method: 'POST', body: { lines: [{ itemType: 'labor', description: 'Brake pads', quantity: 1, unitPrice: 120 }] } });
    expect(post?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('shows the completed state with no further actions', () => {
    stubApi();
    renderWithVendorClient(
      <JobQuotes jobId="wj1" job={job([q({})], { jobStatus: 'COMPLETED', timeline: [{ at: '2026-10-20T01:00:00.000Z', kind: 'READY_RETURN', actor: null, note: null, revision: null }] })} />,
    );
    expect(screen.getByRole('heading', { name: 'Ready to return' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ready to Return/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add an additional quote/ })).not.toBeInTheDocument();
  });
});
