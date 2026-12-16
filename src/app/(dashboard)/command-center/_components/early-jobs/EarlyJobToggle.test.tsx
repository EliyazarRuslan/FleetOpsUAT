// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EarlyJobItem } from '../../_lib/earlyJobs';

const m = vi.hoisted(() => ({ canDecide: true }));
vi.mock('@/components/ui/Toast', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => m.canDecide }) }));

import EarlyJobToggle from './EarlyJobToggle';
import EarlyJobClaimNote from './EarlyJobClaimNote';

const item = (over: Partial<EarlyJobItem> = {}): EarlyJobItem => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45', jobDate: '2026-10-14',
  state: 'SCHEDULED', source: 'AUTO', jobClosed: false, jobStatus: null, taggable: true, retagBlockedReason: null, visitSeq: 1, ccrName: 'Ahmad',
  ccrEmail: 'ahmad@x.com', mobileUserId: null, departedAt: null, departReportedAt: null, startedAt: null,
  departLabel: null, decidedBy: null, decidedAt: null, note: null, ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
function mount(it: EarlyJobItem, ui: React.ReactElement = <EarlyJobToggle jobId="job-1" />) {
  fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (String(url).includes('/decision')
      ? { success: true, data: { changed: true } }
      : { success: true, data: { cutoff: '08:30', tagLimit: '09:15', amount: 25, items: [it] } }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );
}
const body = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/decision'));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};

/** The state chip's words (label + decider), whitespace-normalised. */
const chipText = (decider: string) =>
  screen.getByTitle(decider).parentElement?.textContent?.replace(/\s+/g, ' ');

beforeEach(() => { vi.clearAllMocks(); m.canDecide = true; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('EarlyJobToggle', () => {
  it('is on for a tagged job and untags it', async () => {
    mount(item());
    const sw = await screen.findByRole('switch', { name: 'Early Job' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(sw.textContent).toContain('On');
    fireEvent.click(sw);
    await waitFor(() => expect(body()).toEqual({ jobId: 'job-1', decision: 'UNTAG' }));
  });

  it('re-tags an untagged job', async () => {
    mount(item({ state: 'UNTAGGED' }));
    const sw = await screen.findByRole('switch', { name: 'Early Job' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await waitFor(() => expect(body()).toEqual({ jobId: 'job-1', decision: 'RETAG' }));
  });

  it('is disabled with the server reason when the job cannot be tagged', async () => {
    mount(item({ state: 'UNTAGGED', taggable: false, retagBlockedReason: 'Job Time after 09:15', jobTime: '09:30' }));
    expect(((await screen.findByRole('switch', { name: 'Early Job' })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Job Time after 09:15')).toBeTruthy();
  });

  it('asks a reason to untag after an on-time Depart', async () => {
    mount(item({ state: 'ON_TIME', departedAt: '2026-10-14T00:12:00.000Z' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Early Job' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(body()).toBeNull();
  });

  it('reads only for non-Traffic users', async () => {
    m.canDecide = false;
    mount(item());
    expect(((await screen.findByRole('switch', { name: 'Early Job' })) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('EarlyJobClaimNote', () => {
  it('shows the state and Depart time to everyone, without controls', async () => {
    mount(
      item({ state: 'ON_TIME', departedAt: '2026-10-14T00:12:00.000Z', departLabel: '18 min before 08:30', decidedBy: 'Ahmad' }),
      <EarlyJobClaimNote jobId="job-1" canDecide={false} />,
    );
    expect(await screen.findByText('Depart 08:12 · 18 min before 08:30')).toBeTruthy();
    expect(chipText('Ahmad')).toBe('On time · Ahmad');
    expect(screen.queryByRole('button', { name: /Untag/ })).toBeNull();
  });

  it('gives Traffic the controls', async () => {
    mount(item({ state: 'LATE', departedAt: '2026-10-14T00:47:00.000Z', departLabel: '17 min late' }),
      <EarlyJobClaimNote jobId="job-1" canDecide />);
    expect(await screen.findByRole('button', { name: /Restore Early Job SGD 25\.00/ })).toBeTruthy();
  });

  it('is hidden when the job is not tagged', async () => {
    mount(item({ state: 'UNTAGGED' }), <EarlyJobClaimNote jobId="job-1" canDecide />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Early Job ·/)).toBeNull();
  });
});

function mountWith(fetchImpl: (url: string) => Promise<unknown>, ui: React.ReactElement) {
  fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal('fetch', fetchMock);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );
}
const listOf = (items: EarlyJobItem[]) => ({
  ok: true, json: async () => ({ success: true, data: { cutoff: '08:30', tagLimit: '09:15', amount: 25, items } }),
});

describe('EarlyJobToggle — loading, error, description', () => {
  it('holds a fixed-size placeholder while loading', () => {
    mountWith(() => new Promise(() => {}), <EarlyJobToggle jobId="job-1" />);
    expect(screen.getByTestId('early-job-toggle-placeholder')).toBeTruthy();
  });

  it('offers Traffic a Retry when the tag cannot be loaded', async () => {
    mountWith(async () => ({ ok: false, json: async () => ({ success: false, error: 'boom' }) }), <EarlyJobToggle jobId="job-1" />);
    expect(await screen.findByText("Couldn't load Early Job")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('shows nothing to others when the tag cannot be loaded', async () => {
    m.canDecide = false;
    mountWith(async () => ({ ok: false, json: async () => ({ success: false, error: 'boom' }) }), <EarlyJobToggle jobId="job-1" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('early-job-toggle-placeholder')).toBeNull());
    expect(screen.queryByText("Couldn't load Early Job")).toBeNull();
  });

  it('links the blocked reason to the switch', async () => {
    mount(item({ state: 'UNTAGGED', retagBlockedReason: 'Job Time after 09:15' }));
    const sw = await screen.findByRole('switch', { name: 'Early Job' });
    const id = sw.getAttribute('aria-describedby');
    expect(id && document.getElementById(id)?.textContent).toBe('Job Time after 09:15');
  });
});

describe('shared pending state', () => {
  it('locks the drawer switch while the claim note saves the same job', async () => {
    mountWith(
      (url) => (String(url).includes('/decision') ? new Promise(() => {}) : Promise.resolve(listOf([item()]))),
      <><EarlyJobToggle jobId="job-1" /><EarlyJobClaimNote jobId="job-1" canDecide /></>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Untag Early Job GBF7285T/ }));
    await waitFor(() => expect((screen.getByRole('switch', { name: 'Early Job' }) as HTMLButtonElement).disabled).toBe(true));
    expect((screen.getByRole('button', { name: /Untag Early Job GBF7285T/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('closed job (cancelled after the SGD 25.00 was filed)', () => {
  const closed = item({ state: 'ON_TIME', jobClosed: true, jobStatus: 'CANCELLED', departedAt: '2026-10-14T00:12:00.000Z' });

  it('disables the drawer switch with the reason and shows the chip', async () => {
    mount(closed);
    const sw = (await screen.findByRole('switch', { name: 'Early Job' })) as HTMLButtonElement;
    expect(sw.disabled).toBe(true);
    expect(screen.getByText('Job is cancelled or closed')).toBeTruthy();
    expect(screen.getByText('Job cancelled — Traffic decides')).toBeTruthy();
  });

  it('keeps Take back SGD 25.00 in the claim note for Traffic', async () => {
    mount(closed, <EarlyJobClaimNote jobId="job-1" canDecide />);
    expect(await screen.findByText('Job cancelled — Traffic decides')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Take back Early Job SGD 25\.00/ })).toBeTruthy();
  });
});
