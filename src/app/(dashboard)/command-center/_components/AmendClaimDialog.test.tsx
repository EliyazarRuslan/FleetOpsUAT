// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ClaimReport } from '@/lib/claims/claimCardTypes';

const m = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: m.toast }));

import AmendClaimDialog from './AmendClaimDialog';

const report: ClaimReport = {
  id: 'r2', visitSeq: 1, numberOfDetail: 2, majorJobClaim: null, totalTripAllowance: 4, remarks: null, detailReason: null, amendments: [], expenses: [],
};

function setup(fetchImpl: typeof fetch, onSaved = vi.fn(), onClose = vi.fn()) {
  vi.stubGlobal('fetch', fetchImpl);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <AmendClaimDialog jobId="J1" jobLabel="CRSVC-100" report={report} onClose={onClose} onSaved={onSaved} />
    </QueryClientProvider>,
  );
  return { onSaved, onClose, invalidate };
}

const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const reason = () => screen.getByLabelText(/Reason for change/);
const count = () => screen.getByRole('combobox', { name: /No\. of Detail/ });
const pickCount = (n: string) => {
  fireEvent.click(count());
  fireEvent.click(screen.getByRole('option', { name: n }));
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('AmendClaimDialog', () => {
  it('shows the current count and keeps Save disabled until the count changes and the reason is long enough', () => {
    setup(vi.fn());
    expect(screen.getByText('Amend claim · CRSVC-100 -01')).toBeTruthy();
    expect(screen.getByText('Filed: 2 details')).toBeTruthy();
    expect(count().textContent).toContain('2 (current)');
    expect(save().disabled).toBe(true);
    fireEvent.change(reason(), { target: { value: 'customer added a second car' } });
    expect(save().disabled).toBe(true);
    pickCount('3');
    expect(save().disabled).toBe(false);
    fireEvent.change(reason(), { target: { value: 'short' } });
    expect(save().disabled).toBe(true);
  });

  it('posts the amendment, toasts, invalidates and calls onSaved', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { previous: { numberOfDetail: 2 }, current: { numberOfDetail: 3 } } }),
    });
    const { onSaved, onClose, invalidate } = setup(fetchMock as unknown as typeof fetch);
    pickCount('3');
    fireEvent.change(reason(), { target: { value: 'customer added a second car' } });
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/detailing/reports/r2/amend');
    expect(JSON.parse(init.body)).toEqual({ numberOfDetail: 3, changeReason: 'customer added a second car' });
    expect(m.toast).toHaveBeenCalledWith('Claim updated · 2 → 3 details', 'success');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['job-claims', 'J1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['timesheet-day'] });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the server error inline and stays open', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ success: false, error: 'already amended' }) });
    const { onSaved, onClose } = setup(fetchMock as unknown as typeof fetch);
    pickCount('3');
    fireEvent.change(reason(), { target: { value: 'customer added a second car' } });
    fireEvent.click(save());
    expect(await screen.findByText('already amended')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
