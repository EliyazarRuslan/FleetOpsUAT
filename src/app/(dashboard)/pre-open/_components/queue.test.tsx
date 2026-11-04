// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PreopenListPage, PreopenListRow, UnloggedVoucher } from '../_lib/api';
import { useCheckList } from '../_lib/api';
import { pageHref, stateFromParams } from '../_lib/urlState';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));

import PreopenQueue from './PreopenQueue';
import UnloggedNotice from './UnloggedNotice';

const CHECK_ID = '0b6c1a52-3a0e-4c55-9d0e-6b8d2f3c9a11';
const ROW: PreopenListRow = {
  id: CHECK_ID,
  ref: 'POC-2026-00012',
  plate: 'SBZ1234A',
  status: 'IN_PREP',
  submittedByName: 'Field Ong',
  submittedAt: '2026-11-04T09:30:00.000Z',
  updatedAt: '2026-11-04T10:00:00.000Z',
  qcSignedAt: null,
  actionCount: 3,
  pendingCount: 2,
  workshopCount: 1,
};
const page = (over: Partial<PreopenListPage> = {}): PreopenListPage => ({
  rows: [ROW], total: 1, page: 1, pageSize: 25, counts: { prep: 1, qc: 0 }, unlogged: [], ...over,
});
const VOUCHER: UnloggedVoucher = {
  voucherId: 412, voucherNo: 'VV-000412', plate: 'SKA9876Z', signedAt: '2026-11-04T08:15:00.000Z', createdByName: 'Field Tan',
};

type Reply = { status?: number; body: unknown };
const fetchMock = vi.fn();
let reply: (url: string, init?: RequestInit) => Reply = () => ({ body: { success: true, data: page() } });

function Harness() {
  const state = stateFromParams(new URLSearchParams(nav.search));
  const list = useCheckList(state);
  return <PreopenQueue state={state} list={list} onState={(next) => nav.push(pageHref(next))} />;
}

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const renderQueue = () => render(<QueryClientProvider client={client()}><Harness /></QueryClientProvider>);
/** The table once the rows (not the loading skeleton) are in. */
const loadedTable = async () => {
  await screen.findAllByText('POC-2026-00012');
  return screen.getByRole('table');
};

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
  toastMock.success.mockReset();
  toastMock.error.mockReset();
  reply = () => ({ body: { success: true, data: page() } });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const r = reply(url, init);
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PreopenQueue — table and cards', () => {
  it('shows the table columns above md and the row values', async () => {
    renderQueue();
    const table = await loadedTable();
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Ref', 'Plate', 'Status', 'Open actions', 'Submitted', 'Workshop']);
    const row = within(table).getAllByRole('row')[1];
    expect(within(row).getByText('POC-2026-00012')).toBeTruthy();
    expect(within(row).getByText('SBZ1234A')).toBeTruthy();
    expect(within(row).getByText('In prep')).toBeTruthy();
    expect(within(row).getByText('2/3')).toBeTruthy();
    expect(within(row).getByText('Field Ong')).toBeTruthy();
    expect(within(row).getByText('1 sent')).toBeTruthy();
    expect(table.closest('div')?.className).toMatch(/(?:^|\s)hidden(?:\s|$)/);
    expect(table.closest('div')?.className).toMatch(/md:block/);
  });

  it('shows cards below md', async () => {
    renderQueue();
    await loadedTable();
    const cards = screen.getByRole('list', { name: 'Pre-open checks' });
    expect(cards.className).toMatch(/md:hidden/);
    const card = within(cards).getByRole('button', { name: /SBZ1234A/ });
    expect(within(card).getByText('In prep')).toBeTruthy();
    expect(within(card).getByText('2/3 open')).toBeTruthy();
  });

  it('says "No actions" for a check without any, in the table and on the card', async () => {
    reply = () => ({ body: { success: true, data: page({ rows: [{ ...ROW, actionCount: 0, pendingCount: 0, workshopCount: 0 }] }) } });
    renderQueue();
    const table = await loadedTable();
    const row = within(table).getAllByRole('row')[1];
    expect(within(row).getByText('No actions')).toBeTruthy();
    expect(within(row).queryByText('0/0')).toBeNull();
    const card = within(screen.getByRole('list', { name: 'Pre-open checks' })).getByRole('button', { name: /SBZ1234A/ });
    expect(within(card).getByText('No actions')).toBeTruthy();
    expect(within(card).queryByText(/0\/0/)).toBeNull();
  });

  it('a row click, the row button and a card all set ?check=<id>', async () => {
    renderQueue();
    const table = await loadedTable();
    fireEvent.click(within(table).getByText('Field Ong'));
    expect(nav.push).toHaveBeenLastCalledWith(`/pre-open?check=${CHECK_ID}`);
    nav.push.mockReset();
    fireEvent.click(within(table).getByRole('button', { name: 'Open details for SBZ1234A pre-open check' }));
    expect(nav.push).toHaveBeenLastCalledWith(`/pre-open?check=${CHECK_ID}`);
    nav.push.mockReset();
    fireEvent.click(within(screen.getByRole('list', { name: 'Pre-open checks' })).getByRole('button', { name: /SBZ1234A/ }));
    expect(nav.push).toHaveBeenLastCalledWith(`/pre-open?check=${CHECK_ID}`);
  });

  it('marks the open check as selected', async () => {
    nav.search = `check=${CHECK_ID}`;
    renderQueue();
    const table = await loadedTable();
    expect(within(table).getAllByRole('row')[1].getAttribute('aria-current')).toBe('true');
  });
});

describe('PreopenQueue — states', () => {
  it.each([
    ['', 'Nothing in prep'],
    ['tab=qc', 'Nothing waiting for QC'],
    ['tab=all', 'No pre-open checks yet'],
  ])('empty state for %s', async (search, title) => {
    nav.search = search;
    reply = () => ({ body: { success: true, data: page({ rows: [], total: 0 }) } });
    renderQueue();
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('a search with no matches offers to clear it', async () => {
    nav.search = 'q=ZZZ';
    reply = () => ({ body: { success: true, data: page({ rows: [], total: 0 }) } });
    renderQueue();
    expect(await screen.findByText('No pre-open checks match “ZZZ”')).toBeTruthy();
    // The field's × and the empty state's button both clear; use the empty state's.
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' }).at(-1)!);
    await waitFor(() => expect(nav.push).toHaveBeenLastCalledWith('/pre-open'));
  });

  it('shows ErrorState and retries', async () => {
    reply = () => ({ status: 500, body: { success: false, error: 'Database unavailable' } });
    renderQueue();
    expect(await screen.findByText(/Couldn.t load pre-open checks/)).toBeTruthy();
    const before = fetchMock.mock.calls.length;
    reply = () => ({ body: { success: true, data: page() } });
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
    expect(await loadedTable()).toBeTruthy();
  });

  it('pages through the queue', async () => {
    reply = () => ({ body: { success: true, data: page({ total: 60 }) } });
    renderQueue();
    await loadedTable();
    fireEvent.click(screen.getByRole('button', { name: /page 2/i }));
    expect(nav.push).toHaveBeenLastCalledWith('/pre-open?page=2');
  });

  it('debounces the search into the URL (page reset to 1)', async () => {
    nav.search = 'tab=all&page=3';
    renderQueue();
    await loadedTable();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search plate or ref' }), { target: { value: 'SBZ' } });
    expect(nav.push).not.toHaveBeenCalled();
    await waitFor(() => expect(nav.push).toHaveBeenLastCalledWith('/pre-open?tab=all&q=SBZ'));
  });

  it('All tab: offers a status filter', async () => {
    nav.search = 'tab=all';
    renderQueue();
    await loadedTable();
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeTruthy();
  });

  it('Prep tab: no status filter', async () => {
    renderQueue();
    await loadedTable();
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull();
  });
});

describe('UnloggedNotice', () => {
  const renderNotice = (props: Partial<React.ComponentProps<typeof UnloggedNotice>> = {}) => {
    const onLogged = vi.fn();
    render(
      <QueryClientProvider client={client()}>
        <UnloggedNotice vouchers={[VOUCHER]} canLog onLogged={onLogged} {...props} />
      </QueryClientProvider>,
    );
    return onLogged;
  };

  it('renders nothing when every signed voucher has a check', () => {
    const { container } = render(
      <QueryClientProvider client={client()}><UnloggedNotice vouchers={[]} canLog onLogged={vi.fn()} /></QueryClientProvider>,
    );
    expect(container.textContent).toBe('');
  });

  it('lists the signed vouchers without a check; "Log it" creates the check and opens it', async () => {
    reply = () => ({ status: 201, body: { success: true, data: { created: true, checkId: CHECK_ID, ref: 'POC-2026-00013' } } });
    const onLogged = renderNotice();
    const notice = screen.getByRole('region', { name: 'Signed pre-open checks not logged' });
    expect(within(notice).getByText('VV-000412')).toBeTruthy();
    expect(within(notice).getByText('SKA9876Z')).toBeTruthy();
    fireEvent.click(within(notice).getByRole('button', { name: 'Log it: VV-000412' }));
    await waitFor(() => expect(onLogged).toHaveBeenCalledWith(CHECK_ID));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/pre-open');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ voucherId: 412 });
    expect(toastMock.success).toHaveBeenCalledWith('Logged POC-2026-00013');
  });

  it('an already-logged voucher opens its check', async () => {
    reply = () => ({ body: { success: true, data: { created: false, checkId: CHECK_ID } } });
    const onLogged = renderNotice();
    fireEvent.click(screen.getByRole('button', { name: 'Log it: VV-000412' }));
    await waitFor(() => expect(onLogged).toHaveBeenCalledWith(CHECK_ID));
    expect(toastMock.success).toHaveBeenCalledWith('Already logged — opening the check');
  });

  it('a failed log shows a toast', async () => {
    reply = () => ({ status: 400, body: { success: false, error: 'That voucher is not a signed pre-open check', code: 'NOT_APPLICABLE' } });
    const onLogged = renderNotice();
    fireEvent.click(screen.getByRole('button', { name: 'Log it: VV-000412' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('That voucher is not a signed pre-open check'));
    expect(onLogged).not.toHaveBeenCalled();
  });

  it('without preopen:manage-actions there is no "Log it" button', () => {
    renderNotice({ canLog: false });
    expect(screen.queryByRole('button', { name: /Log it/ })).toBeNull();
    expect(screen.getByText(/Ask a CCE/)).toBeTruthy();
  });
});
