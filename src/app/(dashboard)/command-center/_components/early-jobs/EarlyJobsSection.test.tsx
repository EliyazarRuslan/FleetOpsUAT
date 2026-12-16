// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { EarlyJobItem } from '../../_lib/earlyJobs';

vi.mock('@/components/ui/Toast', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import EarlyJobsSection from './EarlyJobsSection';

const item = (over: Partial<EarlyJobItem> = {}): EarlyJobItem => ({
  jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
  jobDate: '2026-10-14', state: 'LATE', source: 'AUTO', jobClosed: false, jobStatus: null, taggable: true, retagBlockedReason: null, visitSeq: 1,
  ccrName: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com', mobileUserId: 'mu-1',
  departedAt: '2026-10-14T00:47:00.000Z', departReportedAt: null, startedAt: null, departLabel: '17 min late',
  decidedBy: 'Ahmad Rizal', decidedAt: null, note: null, ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;

function mount(items: EarlyJobItem[], canDecide = true, decision?: { ok: boolean; body: unknown }) {
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).includes('/decision')) {
      const r = decision ?? { ok: true, body: { success: true, data: { changed: true } } };
      return { ok: r.ok, json: async () => r.body };
    }
    return { ok: true, json: async () => ({ success: true, data: { cutoff: '08:30', tagLimit: '09:15', amount: 25, items } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EarlyJobsSection date="2026-10-14" canDecide={canDecide} />
    </QueryClientProvider>,
  );
}

const decisionBody = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/decision'));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};
const expand = () => fireEvent.click(screen.getByRole('button', { name: /Early jobs/ }));

/** The state chip's words (label + decider), whitespace-normalised. */
const chipText = (decider: string) =>
  screen.getByTitle(decider).parentElement?.textContent?.replace(/\s+/g, ' ');

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('EarlyJobsSection', () => {
  it('opens by itself while a job is late, Job Time first, with the Depart verdict', async () => {
    mount([item()]);
    expect(await screen.findByText('08:45')).toBeTruthy();
    expect(screen.getByText('08:47 · 17 min late')).toBeTruthy();
    expect(chipText('Ahmad Rizal')).toBe('Late — SGD 25.00 held · Ahmad Rizal');
    expect(screen.getByText('1 late')).toBeTruthy();
    expect(screen.getByText('DTL0000412')).toBeTruthy();
  });

  it('shows the phone time of an offline Depart and the Start time', async () => {
    mount([item({ departReportedAt: '2026-10-14T00:20:00.000Z', startedAt: '2026-10-14T01:05:00.000Z' })]);
    expect(await screen.findByText('phone says 08:20')).toBeTruthy();
    expect(screen.getByText('Start 09:05')).toBeTruthy();
  });

  it('asks for a reason before restoring', async () => {
    mount([item()]);
    fireEvent.click(await screen.findByRole('button', { name: /Restore Early Job SGD 25\.00 for GBF7285T/ }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Restore SGD 25.00' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Jam on PIE' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', decision: 'RESTORE', note: 'Jam on PIE' }));
  });

  it('asks for a reason to untag after a Depart outcome', async () => {
    mount([item({ state: 'ON_TIME', departLabel: '12 min before 08:30' })]);
    await screen.findByText('1 job');
    expand();
    fireEvent.click(await screen.findByRole('button', { name: /Untag Early Job GBF7285T/ }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(decisionBody()).toBeNull();
  });

  it('untags a scheduled job in one click (office planning, no reason)', async () => {
    mount([item({ state: 'SCHEDULED', departedAt: null, departLabel: null, decidedBy: null, ccrName: null, ccrEmail: null })]);
    await screen.findByText('1 job');
    expand();
    expect(await screen.findByText('Not assigned')).toBeTruthy();
    expect(screen.getByText('Not departed yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Untag Early Job GBF7285T/ }));
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', decision: 'UNTAG' }));
  });

  it('re-tags an untagged job without a reason', async () => {
    mount([item({ state: 'UNTAGGED', departedAt: null, departLabel: null })]);
    await screen.findByText('None today');
    expand();
    fireEvent.click(await screen.findByRole('button', { name: /Re-tag Early Job GBF7285T/ }));
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', decision: 'RETAG' }));
  });

  it('cannot re-tag a job the server blocks, and says why', async () => {
    mount([item({ state: 'UNTAGGED', taggable: false, retagBlockedReason: 'Job Time after 09:15', jobTime: '09:30', departedAt: null, departLabel: null })]);
    await screen.findByText('None today');
    expand();
    const retag = (await screen.findByRole('button', { name: /Re-tag Early Job GBF7285T/ })) as HTMLButtonElement;
    expect(retag.disabled).toBe(true);
    expect(screen.getByText('Job Time after 09:15')).toBeTruthy();
  });

  it('shows the server error text as is', async () => {
    mount([item({ state: 'SCHEDULED', departedAt: null, departLabel: null })], true, {
      ok: false, body: { success: false, error: 'Ahmad Rizal already has an early $25 today (DTL0000399)' },
    });
    await screen.findByText('1 job');
    expand();
    fireEvent.click(await screen.findByRole('button', { name: /Untag Early Job GBF7285T/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ahmad Rizal already has an early $25 today (DTL0000399)', 6000));
  });

  it('keeps a collapsed header on a quiet day with the auto-tag explanation', async () => {
    mount([]);
    expect(await screen.findByText('None today')).toBeTruthy();
    expand();
    expect(await screen.findByText('No early jobs today — jobs with Job Time up to 09:15 are tagged automatically.')).toBeTruthy();
  });

  it('shows the load error with Retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ success: false, error: 'boom' }) })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <EarlyJobsSection date="2026-10-14" canDecide />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Couldn't load")).toBeTruthy();
    expand();
    expect(await screen.findByText('Early jobs could not be loaded — boom')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('stays hidden for users without the Traffic grant (and does not fetch)', async () => {
    mount([item()], false);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Early jobs')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('EarlyJobsSection — per-job pending and a11y', () => {
  const two = [
    item({ state: 'LATE' }),
    item({ jobId: 'job-2', vehicleNumber: 'SGX1234A', state: 'LATE' }),
  ];
  const hang = (items: EarlyJobItem[]) => {
    fetchMock = vi.fn((url: string) => (String(url).includes('/decision')
      ? new Promise(() => {})
      : Promise.resolve({ ok: true, json: async () => ({ success: true, data: { cutoff: '08:30', tagLimit: '09:15', amount: 25, items } }) })));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <EarlyJobsSection date="2026-10-14" canDecide />
      </QueryClientProvider>,
    );
  };
  const btn = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
  const restore = async (plate: string) => {
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`Restore Early Job SGD 25\\.00 for ${plate}`) }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Jam on PIE' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore SGD 25.00' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };

  it('locks every control of each saving job, and only those jobs', async () => {
    hang([...two, item({ jobId: 'job-3', vehicleNumber: 'SBA9Z', state: 'LATE' })]);
    await restore('GBF7285T');
    await restore('SGX1234A');
    await waitFor(() => expect(btn(/Restore Early Job SGD 25\.00 for GBF7285T/).disabled).toBe(true));
    expect(btn(/Untag Early Job GBF7285T/).disabled).toBe(true);
    expect(btn(/Restore Early Job SGD 25\.00 for SGX1234A/).disabled).toBe(true);
    expect(btn(/Untag Early Job SGX1234A/).disabled).toBe(true);
    expect(btn(/Restore Early Job SGD 25\.00 for SBA9Z/).disabled).toBe(false);
    expect(btn(/Restore Early Job SGD 25\.00 for GBF7285T/).getAttribute('aria-busy')).toBe('true');
  });

  it('links the blocked reason to Re-tag', async () => {
    mount([item({ state: 'UNTAGGED', retagBlockedReason: 'Job Time after 09:15' })]);
    await screen.findByText('None today');
    expand();
    const retag = await screen.findByRole('button', { name: /Re-tag Early Job GBF7285T/ });
    const id = retag.getAttribute('aria-describedby');
    expect(id && document.getElementById(id)?.textContent).toBe('Job Time after 09:15');
  });

  it('truncates a long decider name with the full name on hover', async () => {
    mount([item({ decidedBy: 'Muhammad Abdul Rahman bin Ismail' })]);
    const by = await screen.findByTitle('Muhammad Abdul Rahman bin Ismail');
    expect(by.className).toContain('truncate');
  });
});

describe('EarlyJobsSection — job closed after the SGD 25.00 was filed', () => {
  const closed = (over: Partial<EarlyJobItem> = {}) => item({
    state: 'ON_TIME', departLabel: '12 min before 08:30', jobClosed: true, jobStatus: 'CANCELLED', ...over,
  });

  it('opens by itself and shows the closed chip with Take back SGD 25.00 and no Re-tag', async () => {
    mount([closed()]);
    expect(await screen.findByText('Job cancelled — Traffic decides')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Take back Early Job SGD 25\.00 for GBF7285T/ }).textContent).toContain('Take back SGD 25.00');
    expect(screen.getByText('Leave as is to keep the SGD 25.00')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Re-tag/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Untag Early Job/ })).toBeNull();
  });

  it('names a failed job', async () => {
    mount([closed({ jobStatus: 'FAILED', state: 'RESTORED' })]);
    expect(await screen.findByText('Job failed — Traffic decides')).toBeTruthy();
  });

  it('takes the SGD 25.00 back only with a reason', async () => {
    mount([closed()]);
    fireEvent.click(await screen.findByRole('button', { name: /Take back Early Job SGD 25\.00 for GBF7285T/ }));
    const dialog = await screen.findByRole('dialog');
    expect(decisionBody()).toBeNull();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Customer cancelled' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take back SGD 25.00' }));
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', decision: 'UNTAG', note: 'Customer cancelled' }));
  });
});
