// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EarlyStartItem } from '../../_lib/earlyStarts';

vi.mock('@/components/ui/Toast', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import EarlyStartsSection from './EarlyStartsSection';

const item = (over: Partial<EarlyStartItem> = {}): EarlyStartItem => ({
  key: 'job-1:1:mu-1', jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme',
  workshop: 'MV Changi', scope: 'Servicing', visitSeq: 1, mobileUserId: 'mu-1', ccrName: 'Ahmad Rizal',
  ccrEmail: 'ahmad@x.com', startedAt: '2026-10-12T23:52:00.000Z', completedAt: '2026-10-13T01:40:00.000Z',
  minutesEarly: 38, state: 'PENDING', requestedByCcr: true, reportId: 'rep-1', numberOfDetail: 1,
  reportTier: null, decidedBy: null, decidedAt: null, note: null, ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;

function mount(items: EarlyStartItem[], canDecide = true) {
  fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (String(url).includes('/decision')
      ? { success: true, data: { changed: true } }
      : { success: true, data: { cutoff: '08:30', amount: 25, items } }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EarlyStartsSection date="2026-10-13" canDecide={canDecide} />
    </QueryClientProvider>,
  );
}

const decisionBody = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/decision'));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('EarlyStartsSection', () => {
  it('shows a pending visit open, Start time first, with how early and the CCR request', async () => {
    mount([item()]);
    expect(await screen.findByText('07:52')).toBeTruthy();
    expect(screen.getByText('38 min early')).toBeTruthy();
    expect(screen.getByText('Requested by CCR')).toBeTruthy();
    expect(screen.getByText('1 awaiting')).toBeTruthy();
  });

  it('authorizes in one click for the right visit', async () => {
    mount([item()]);
    fireEvent.click(await screen.findByRole('button', { name: /Authorize early-start \$25 for GBF7285T/ }));
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', visitSeq: 1, mobileUserId: 'mu-1', decision: 'AUTHORIZED' }));
  });

  it('asks for a reason before declining', async () => {
    mount([item()]);
    fireEvent.click(await screen.findByRole('button', { name: /Decline early-start/ }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Decline' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Pressed Start at home' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(decisionBody()).toMatchObject({ decision: 'DECLINED', note: 'Pressed Start at home' }));
  });

  it('starts collapsed when nothing awaits Traffic; Withdraw on an authorized visit', async () => {
    mount([item({ state: 'AUTHORIZED', decidedBy: 'Lee K' })]);
    fireEvent.click(await screen.findByRole('button', { name: /Early starts/ }));
    expect(await screen.findByText(/Authorized · Lee K/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
  });

  it('stays hidden for users without the Traffic grant (and does not fetch)', async () => {
    mount([item()], false);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Early starts')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps a collapsed "None today" header on a quiet day so Traffic can find it', async () => {
    mount([]);
    expect(await screen.findByText('None today')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Early starts/ }));
    expect(await screen.findByText(/No CCR visit on this day started before 08:30/)).toBeTruthy();
  });

  it('shows an error line with Retry when the list fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ success: false, error: 'Failed to load early starts' }) })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <EarlyStartsSection date="2026-10-13" canDecide />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Couldn't load")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Early starts/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Failed to load early starts');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
