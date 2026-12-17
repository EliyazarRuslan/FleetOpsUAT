/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApproverContext } from './reviewTypes';
import ReviewDrawer from './ReviewDrawer';

const { toastSuccess } = vi.hoisted(() => ({ toastSuccess: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

const item = (id: number, itemType: string, description: string, unitPrice: number, markupFactor: 1.3 | 1.5 | null = null) => ({
  id, itemType, description, quantity: 1, unitPrice, totalPrice: unitPrice, markupFactor, customerUnitPrice: null, customerTotal: null,
});

const CTX: ApproverContext = {
  quotation: {
    id: 9, ref: 'Q-9', kind: 'ORIGINAL', status: 'PENDING', revision: 2, submittedAt: '2026-10-19T02:00:00.000Z',
    pricing: {
      items: [item(1, 'material', 'Headlamp', 640), item(2, 'labor', 'Respray', 600)],
      vendorTotals: { subtotal: 1240, taxAmount: 111.6, totalAmount: 1351.6 },
      customerTotals: null, margin: null,
    },
  },
  vehicle: { plate: 'SNB4821K', model: 'Toyota Corolla' },
  customerName: 'ACME Logistics',
  vendor: { id: 'v1', name: 'Ali Motors', stats90d: { quotes: 14, approvalRate: 0.857, medianHoursToSubmit: 2.5, medianHoursToReadyReturn: 30 } },
  threshold: { kind: 'ORIGINAL', approvedSubtotalOnJob: 0, thisSubtotal: 1240, basis: 1240, threshold: 1000, processKey: 'GB_QUOTA_MGR', approver: 'Manager' },
  photos: ['/uploads/p1.jpg'],
  diff: {
    fromRevision: 1, toRevision: 2, subtotalDelta: -80,
    added: [{ itemType: 'labor', description: 'Respray', quantity: 1, unitPrice: 600 }],
    removed: [{ itemType: 'labor', description: 'Polish', quantity: 1, unitPrice: 100 }],
    changed: [{ itemType: 'material', description: 'Headlamp', field: 'unitPrice', from: 720, to: 640 }],
  },
  markupNeedsAttention: true,
  canSetMarkup: true,
};

const BANNER = 'The vendor changed this quote — set markup on the new or changed lines.';
const ctxReply = (over: Partial<ApproverContext>, quotation: Partial<ApproverContext['quotation']> = {}): Record<string, Reply> => ({
  'GET /api/workshop/quotations/9/context': {
    status: 200, body: { success: true, data: { ...CTX, ...over, quotation: { ...CTX.quotation, ...quotation } } },
  },
});

interface Call { url: string; method: string; body: unknown }
type Reply = { status: number; body: unknown };

function stubApi(opts: { inbox?: unknown[]; replies?: Record<string, Reply> } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    const reply =
      opts.replies?.[`${method} ${url}`] ??
      (url.endsWith('/context') ? { status: 200, body: { success: true, data: CTX } }
        : url === '/api/workflow/my-approvals' ? { status: 200, body: { success: true, data: opts.inbox ?? [] } }
          : { status: 200, body: { success: true, data: CTX.quotation.pricing } });
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

function renderDrawer(props: { knownAssignee?: boolean; onClose?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = props.onClose ?? vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ReviewDrawer quotationId={9} knownAssignee={props.knownAssignee} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastSuccess.mockReset();
});

describe('approver review drawer', () => {
  it('renders the context card, threshold meter and vendor KPIs', async () => {
    stubApi();
    renderDrawer({ knownAssignee: true });
    expect(await screen.findByText('SNB4821K')).toBeInTheDocument();
    expect(screen.getByText('ACME Logistics')).toBeInTheDocument();
    expect(screen.getByText('Ali Motors')).toBeInTheDocument();
    expect(screen.getByText('86%')).toBeInTheDocument();
    expect(screen.getByText('2.5 h')).toBeInTheDocument();
    const meter = screen.getByRole('meter');
    expect(meter).toHaveAccessibleName('SGD 1,240 of SGD 1,000 → Manager approval');
    expect(screen.getByAltText('Vehicle condition, 1 of 1')).toHaveAttribute('loading', 'lazy');
  });

  it('renders the revision diff', async () => {
    stubApi();
    renderDrawer({ knownAssignee: true });
    const diff = (await screen.findByRole('heading', { name: 'Changes r1 → r2' })).closest('section') as HTMLElement;
    expect(within(diff).getByText('Added:', { exact: false }).parentElement).toHaveTextContent('Respray');
    expect(within(diff).getByText('Polish').closest('span')).toHaveClass('line-through');
    expect(within(diff).getByText(/SGD 720\.00/)).toBeInTheDocument();
    expect(within(diff).getByLabelText('down')).toBeInTheDocument();
    expect(within(diff).getByText('Subtotal −SGD 80.00')).toBeInTheDocument();
  });

  it('toggles markup per line, applies shortcuts, shows totals + margin and saves the payload', async () => {
    const calls = stubApi();
    renderDrawer({ knownAssignee: true });
    await screen.findByText('SNB4821K');
    expect(screen.getByText('Set every line')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '×1.5 all parts' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Markup for Respray' })).getByRole('radio', { name: '×1.3' }));
    expect(within(screen.getByRole('radiogroup', { name: 'Markup for Headlamp' })).getByRole('radio', { name: '×1.5' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('SGD 1,740.00')).toBeInTheDocument(); // 960 + 780
    expect(screen.getByText('SGD 500.00 · 40.3%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save markup' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Markup saved'));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: '/api/workshop/quotations/9/markup',
      body: { lines: [{ itemId: 1, factor: 1.5 }, { itemId: 2, factor: 1.3 }] },
    });
  });

  it('asks before discarding unsaved markup on close', async () => {
    stubApi();
    const { onClose } = renderDrawer({ knownAssignee: true });
    await screen.findByText('SNB4821K');
    fireEvent.click(screen.getByRole('button', { name: '×1.3 all labour' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(await screen.findByText('Discard changes?')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('validates the reject reason and posts it to the existing reject route', async () => {
    const calls = stubApi();
    renderDrawer({ knownAssignee: true });
    await screen.findByText('SNB4821K');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const reason = screen.getByLabelText('Reason for the vendor');
    fireEvent.change(reason, { target: { value: 'no' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
    expect(screen.getByText('Give a reason of at least 5 characters')).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/reject'))).toBe(false);
    fireEvent.change(reason, { target: { value: 'Labour too high' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
    await waitFor(() => expect(calls.find((c) => c.url === '/api/workshop/quotations/9/reject')).toMatchObject({ body: { reason: 'Labour too high' } }));
  });

  it('shows the still-routing 409 verbatim', async () => {
    const msg = 'This vendor quote is still being routed for approval — try again in a minute';
    stubApi({ replies: { 'POST /api/workshop/quotations/9/approve': { status: 409, body: { success: false, error: msg } } } });
    renderDrawer({ knownAssignee: true });
    await screen.findByText('SNB4821K');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(msg);
  });

  it('disables the decision for a vendor quote that is not in the user inbox', async () => {
    stubApi({ inbox: [{ objectType: 'QUOTATION', objectId: '77' }] });
    renderDrawer();
    await screen.findByText('SNB4821K');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Approve' })).toHaveAccessibleDescription(/assigned approver/);
  });

  it('enables the decision when the quote is in the user inbox', async () => {
    stubApi({ inbox: [{ objectType: 'QUOTATION', objectId: '9' }] });
    renderDrawer();
    await screen.findByText('SNB4821K');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled());
  });

  it('asks for markup on changed lines after a vendor amend', async () => {
    stubApi();
    renderDrawer({ knownAssignee: true });
    expect(await screen.findByText(BANNER)).toBeInTheDocument();
  });

  it.each([
    ['first revision', ctxReply({}, { revision: 1 })],
    ['every line priced', ctxReply({ markupNeedsAttention: false })],
  ])('no amend banner: %s', async (_label, replies) => {
    stubApi({ replies });
    renderDrawer({ knownAssignee: true });
    expect(await screen.findByText('SNB4821K')).toBeInTheDocument();
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });

  it('without the pricing permission: vendor prices read-only, no markup controls or margin', async () => {
    stubApi({ replies: ctxReply({ canSetMarkup: false, markupNeedsAttention: false }) });
    renderDrawer({ knownAssignee: true });
    expect(await screen.findByText("You don't have access to customer pricing.")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Vendor prices' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save markup' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Margin/)).not.toBeInTheDocument();
  });
});
