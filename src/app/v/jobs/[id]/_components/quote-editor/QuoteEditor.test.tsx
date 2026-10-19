/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithVendorClient } from '../../../../_components/testUtils';
import type { VendorQuotationDto } from '../../../../_lib/types';
import QuoteEditorSlot from './QuoteEditorSlot';

const { toastSuccess } = vi.hoisted(() => ({ toastSuccess: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

type Reply = { status: number; body: unknown };
interface Call { method: string; url: string; body: Record<string, unknown> | null; key: string | undefined }

/** fetch stub: GET templates answered; PATCH replies come from a queue. */
function stubApi(patchReplies: Reply[] = []) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null, key: headers['Idempotency-Key'] });
    const reply = url === '/api/vendor/templates'
      ? { status: 200, body: { success: true, data: ['Respray front bumper', 'Replace headlamp'] } }
      : patchReplies.shift() ?? { status: 200, body: { success: true, data: { revision: 1, savedAt: '2026-10-19T02:42:00.000Z' } } };
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}
const patches = (calls: Call[]) => calls.filter((c) => c.method === 'PATCH');

function quote(over: Partial<VendorQuotationDto> = {}): VendorQuotationDto {
  return {
    id: 9, ref: 'Q-9', kind: 'ORIGINAL', status: 'AWAITING_VENDOR', statusLabel: 'Quote needed', revision: 1,
    subtotal: 0, taxAmount: 0, totalAmount: 0, rejectionReason: null, submittedAt: null, authorisedAt: null,
    estimatedReadyAt: null, lines: [], draft: null, ...over,
  };
}
const filled = (over: Partial<VendorQuotationDto> = {}) =>
  quote({ lines: [{ itemType: 'labor', description: 'Respray', quantity: 1, unitPrice: 1200, totalPrice: 1200 }], ...over });

const render = (q: VendorQuotationDto) => renderWithVendorClient(<QuoteEditorSlot jobId="wj1" quotation={q} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  toastSuccess.mockReset();
});

describe('quote editor', () => {
  it('is read-only once APPROVED', () => {
    stubApi();
    render(filled({ status: 'APPROVED', statusLabel: 'Approved' }));
    expect(screen.queryByRole('heading', { name: /Write your quote/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Quotation' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Amend quote/ })).not.toBeInTheDocument();
  });

  it('shows the rejection reason and live totals, never an approval threshold', async () => {
    stubApi();
    render(filled({ status: 'REJECTED', rejectionReason: 'Labour too high' }));
    expect(screen.getByText('Goldbell asked for changes')).toBeInTheDocument();
    expect(screen.getByText('Labour too high')).toBeInTheDocument();
    const totals = screen.getByRole('complementary', { name: 'Quote totals' });
    expect(within(totals).getByText('$1,308.00')).toBeInTheDocument();
    type('Line 1 unit price', '900');
    expect(within(totals).getByText('$981.00')).toBeInTheDocument();
    type('Line 1 unit price', '5000');
    fireEvent.click(screen.getByRole('button', { name: /Review & send/ }));
    await screen.findByRole('dialog');
    expect(document.body).not.toHaveTextContent(/manager|1,000\b|threshold/i);
  });

  it('shows desktop column headings and names every input per line', () => {
    stubApi();
    render(filled());
    for (const h of ['Type', 'Description', 'Qty', 'Unit price (SGD)', 'Line total']) {
      expect(screen.getAllByText(h).some((el) => el.closest('[aria-hidden="true"]'))).toBe(true);
    }
    expect(screen.getByRole('combobox', { name: 'Line 1 description' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Line 1 quantity' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Line 1 unit price' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Line 1 type' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Line 1 total' })).toHaveTextContent('$1,200.00');
  });

  it('leaves invalid lines out of the totals and gates review until fixed', () => {
    stubApi();
    render(filled());
    fireEvent.click(screen.getByRole('button', { name: /Add line/ }));
    type('Line 2 description', 'Clips');
    type('Line 2 unit price', '9.999');
    const totals = screen.getByRole('complementary', { name: 'Quote totals' });
    expect(within(totals).getByText('$1,308.00')).toBeInTheDocument();
    expect(within(totals).getByText('1 line needs fixing')).toBeInTheDocument();
    const review = screen.getByRole('button', { name: /Review & send/ });
    expect(review).toHaveAttribute('aria-disabled', 'true');
    expect(review).toHaveAccessibleDescription(/1 line needs fixing/);
    fireEvent.click(review);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Line 2 unit price')).toHaveFocus();
    type('Line 2 unit price', '10');
    expect(review).toHaveAttribute('aria-disabled', 'false');
    expect(within(totals).queryByText(/needs fixing/)).not.toBeInTheDocument();
  });

  it('ties validation messages to their field and blocks review until fixed', () => {
    stubApi();
    render(quote());
    type('Line 1 quantity', '1.234');
    const qty = screen.getByLabelText('Line 1 quantity');
    expect(qty).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(qty.getAttribute('aria-describedby') ?? '')).toHaveTextContent('At most 2 decimal places');
    fireEvent.click(screen.getByRole('button', { name: /Review & send/ }));
    expect(screen.getByText('1 line needs attention before sending.')).toBeInTheDocument();
    expect(screen.getByText('Describe the work or part')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('autosaves 1.5 s after the last change, then stops for good on 409', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const calls = stubApi([
      { status: 200, body: { success: true, data: { revision: 1, savedAt: '2026-10-19T02:42:00.000Z' } } },
      { status: 409, body: { success: false, error: 'Quotation changed — reload' } },
    ]);
    render(quote());
    type('Line 1 description', 'Respr');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    type('Line 1 description', 'Respray');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(patches(calls)).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(patches(calls)).toHaveLength(1);
    expect(patches(calls)[0].body).toMatchObject({ action: 'draft', expectedRevision: 1, lines: [{ description: 'Respray', quantity: 1, unitPrice: null }] });
    expect(patches(calls)[0].key).toBeUndefined();
    expect(screen.getByText('Saved 10:42')).toBeInTheDocument();

    type('Line 1 description', 'Respray bumper');
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(screen.getByRole('alert')).toHaveTextContent('This quote changed elsewhere — reload');
    type('Line 1 description', 'Respray bumper now');
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(patches(calls)).toHaveLength(2);
    expect(screen.getByLabelText('Line 1 description')).toHaveValue('Respray bumper now');
  });

  it('shows a retrying pill after a failed save and retries with the latest content', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const calls = stubApi([{ status: 503, body: { success: false, error: 'Service unavailable' } }]);
    render(quote());
    type('Line 1 description', 'Respray');
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(screen.getByText("Couldn't save — retrying")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(patches(calls)).toHaveLength(2);
    expect(screen.getByText('Saved 10:42')).toBeInTheDocument();
  });

  it('submits through the review sheet, reusing the Idempotency-Key on retry', async () => {
    const calls = stubApi([
      { status: 503, body: { success: false, error: 'Busy — please try again' } },
      { status: 200, body: { success: true, data: filled({ status: 'PENDING', revision: 2 }) } },
    ]);
    render(filled());
    fireEvent.click(screen.getByRole('button', { name: /Review & send/ }));
    const sheet = await screen.findByRole('dialog', { name: /Send quote to Goldbell/ });
    fireEvent.change(within(sheet).getByLabelText(/Note to Goldbell/), { target: { value: 'Parts in stock' } });
    fireEvent.click(within(sheet).getByRole('button', { name: /Send quote/ }));
    expect(await within(sheet).findByText('Busy — please try again')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: /Send quote/ }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Quote sent to Goldbell'));
    const [first, second] = patches(calls);
    expect(first.body).toMatchObject({ action: 'submit', expectedRevision: 1, notes: 'Parts in stock', lines: [{ description: 'Respray', quantity: 1, unitPrice: 1200 }] });
    expect(first.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.key).toBe(first.key);
  });

  it('amends a PENDING quote from the read-only view', async () => {
    const calls = stubApi([{ status: 200, body: { success: true, data: filled({ status: 'PENDING', revision: 3 }) } }]);
    render(filled({ status: 'PENDING', statusLabel: 'Waiting for approval', revision: 2 }));
    fireEvent.click(screen.getByRole('button', { name: /Amend quote/ }));
    expect(screen.getByRole('heading', { name: 'Amend your quote' })).toBeInTheDocument();
    type('Line 1 unit price', '950');
    fireEvent.click(screen.getByRole('button', { name: /Review amendment/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Send amended quote/ }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Amended quote sent to Goldbell'));
    expect(patches(calls)[0].body).toMatchObject({ action: 'amend', expectedRevision: 2, lines: [{ unitPrice: 950 }] });
  });

  it('withdraws a PENDING quote with an optional reason', async () => {
    const calls = stubApi([{ status: 200, body: { success: true, data: filled({ status: 'WITHDRAWN' }) } }]);
    render(filled({ status: 'PENDING', revision: 2 }));
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Wrong vehicle' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw quote' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Quote withdrawn'));
    expect(patches(calls)[0]).toMatchObject({ body: { action: 'withdraw', expectedRevision: 2, reason: 'Wrong vehicle' } });
    expect(patches(calls)[0].key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('is keyboard friendly: add line, type arrows, template combobox, undo remove', async () => {
    stubApi();
    render(quote());
    fireEvent.click(screen.getByRole('button', { name: /Add line/ }));
    expect(screen.getByLabelText('Line 2 description')).toHaveFocus();

    const group = screen.getByRole('radiogroup', { name: 'Line 2 type' });
    const labour = within(group).getByRole('radio', { name: 'Labour' });
    expect(labour).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(labour, { key: 'ArrowRight' });
    expect(within(group).getByRole('radio', { name: 'Service' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('radio', { name: 'Service' })).toHaveFocus();

    const combo = screen.getByRole('combobox', { name: 'Line 2 description' });
    await waitFor(() => fireEvent.change(combo, { target: { value: 'head' } }));
    await waitFor(() => expect(combo).toHaveAttribute('aria-expanded', 'true'));
    fireEvent.keyDown(combo, { key: 'ArrowDown' });
    expect(combo.getAttribute('aria-activedescendant')).toBeTruthy();
    fireEvent.keyDown(combo, { key: 'Enter' });
    expect(combo).toHaveValue('Replace headlamp');

    fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    expect(screen.queryByLabelText('Line 2 description')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Line 2 description')).toHaveValue('Replace headlamp');
  });
});
