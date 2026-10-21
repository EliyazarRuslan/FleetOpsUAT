// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JobQuotations from './JobQuotations';

vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true }) }));

const quote = (revision: number | null) => ({
  id: 9, quotationRef: 'Q-9', status: 'PENDING', revision, subtotal: 100, taxAmount: 9, totalAmount: 109,
  rejectionReason: null, rejectedBy: null, assignedApprover: null, approvedAt: null,
  createdAt: '2026-10-20T00:00:00Z', notes: null, items: [],
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
let approveReply: () => Response;
const calls = (url: string) => fetchMock.mock.calls.filter(([u]) => String(u) === url);

function setup(revision: number | null) {
  fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/workshop/wj-1/quotations') return json({ success: true, data: [quote(revision)] });
    if (url === '/api/settings/quotation-approvers') return json({ success: true, data: [] });
    if (url === '/api/workshop/quotations/9/approve') return approveReply();
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><JobQuotations jobId="wj-1" /></QueryClientProvider>);
}

beforeEach(() => { approveReply = () => json({ success: true, data: {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('JobQuotations quick Approve — revision binding', () => {
  it('sends the revision on the card as expectedRevision', async () => {
    setup(2);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls('/api/workshop/quotations/9/approve')).toHaveLength(1));
    const [, init] = calls('/api/workshop/quotations/9/approve')[0];
    expect(JSON.parse(String(init.body))).toEqual({ expectedRevision: 2 });
  });

  it('sends no body when the DB has no revision (old behaviour)', async () => {
    setup(null);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls('/api/workshop/quotations/9/approve')).toHaveLength(1));
    expect(calls('/api/workshop/quotations/9/approve')[0][1].body).toBeUndefined();
  });

  it('on 409 shows the server message and refetches the list', async () => {
    approveReply = () => json({ success: false, error: 'The vendor changed this quote after you opened it' }, 409);
    setup(2);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/vendor changed this quote after you opened it/)).toBeTruthy();
    await waitFor(() => expect(calls('/api/workshop/wj-1/quotations').length).toBeGreaterThanOrEqual(2));
  });
});
