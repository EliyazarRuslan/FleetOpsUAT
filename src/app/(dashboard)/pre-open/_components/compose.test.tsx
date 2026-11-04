// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CheckStatus } from '@/lib/preopen/types';
import type { PreopenCheckDetail, PreopenListPage } from '../_lib/api';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
const lists = vi.hoisted(() => ({ page: null as unknown, detail: null as unknown }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.push }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ loaded: true, canView: true, canCreate: true, canEdit: () => true, canDo: () => true }),
}));
vi.mock('../_lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../_lib/api')>();
  const ok = (data: unknown) => ({ data, isLoading: false, isError: false, error: null, refetch: vi.fn() });
  return {
    ...actual,
    useCheckList: () => ok(lists.page),
    useCheckDetail: (id: string | null) => (id ? ok(lists.detail) : { ...ok(undefined) }),
  };
});

import PreopenPage from '../page';
import PreopenPanel from './PreopenPanel';

const CHECK_ID = '0b6c1a52-3a0e-4c55-9d0e-6b8d2f3c9a11';
const A1 = '1f0c2d1e-6a3b-4c1d-8e2f-0a1b2c3d4e51';
const A2 = '1f0c2d1e-6a3b-4c1d-8e2f-0a1b2c3d4e52';
const A3 = '1f0c2d1e-6a3b-4c1d-8e2f-0a1b2c3d4e53';

type Action = PreopenCheckDetail['actions'][number];
const action = (over: Partial<Action> & Pick<Action, 'id' | 'label'>): Action => ({
  checkId: CHECK_ID, source: 'DERIVED', category: 'BODYWORK', fieldRef: null, markIds: [], status: 'OPEN',
  assigneeNote: null, doneNote: null, waiveReason: null, doneBy: null, doneByName: null, doneAt: null,
  verifiedBy: null, verifiedByName: null, verifiedAt: null, workshopJobId: null, sort: 0,
  createdBy: null, createdAt: null, updatedAt: null, ...over,
});

const VIEW: PreopenCheckDetail = {
  id: CHECK_ID,
  ref: 'POC-2026-00012',
  voucherId: 412,
  conditionId: null,
  vehicleNumber: 'SBZ1234A',
  status: 'IN_PREP',
  submittedBy: 'mobile-1',
  submittedByName: 'Field Ong',
  submittedAt: '2026-11-04T09:30:00.000Z',
  qcSignedBy: null,
  qcSignedByName: null,
  qcSignedAt: null,
  qcNote: null,
  suggestedStatus: 'Pending QC',
  confirmedStatus: null,
  consumedByKind: null,
  consumedRef: null,
  consumedAt: null,
  lapsedAt: null,
  createdAt: '2026-11-04T09:30:00.000Z',
  updatedAt: '2026-11-04T10:00:00.000Z',
  rowVersion: '0x00000000000007D1',
  pdfReady: false,
  actions: [
    action({ id: A1, label: 'Front door (L) · scratch', sort: 1 }),
    action({ id: A2, label: 'Rear bumper dent', sort: 2 }),
    action({ id: A3, label: 'Boot mat missing', category: 'KIT', sort: 3 }),
  ],
  events: [],
  formSections: [
    { key: 'kit', title: 'Breakdown & emergency kit', fields: [{ key: 'jack', label: 'Jack', value: 'MISSING', detail: null }] },
  ],
  stage1: null,
  itemPhotos: [],
  qcSignState: { ok: false, reason: 'Not ready for QC' },
};

const viewAt = (status: CheckStatus, over: Partial<PreopenCheckDetail> = {}): PreopenCheckDetail => ({ ...VIEW, status, ...over });

const ROW = {
  id: CHECK_ID, ref: VIEW.ref, plate: 'SBZ1234A', status: 'IN_PREP', actionCount: 3, pendingCount: 3, workshopCount: 0,
  submittedAt: VIEW.submittedAt, submittedByName: 'Field Ong',
};
const PAGE = { rows: [ROW], total: 1, page: 1, pageSize: 25, counts: { prep: 1, qc: 0 }, unlogged: [] } as unknown as PreopenListPage;

const fetchMock = vi.fn();
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const wrap = (node: React.ReactNode) => <QueryClientProvider client={client()}>{node}</QueryClientProvider>;

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
  lists.page = PAGE;
  lists.detail = VIEW;
  for (const fn of [toastMock, toastMock.success, toastMock.error, toastMock.info, toastMock.warning]) fn.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    const data = url.startsWith('/api/auth/me') ? { id: 7 } : url.startsWith('/api/vendors') ? [] : { check: VIEW, workshopJobId: 'WS-901', vendor: null };
    return { ok: true, status: 200, json: async () => ({ success: true, data }) };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/pre-open page composition', () => {
  it('lists the checks and opens the drawer with both columns on a row click', () => {
    const { rerender } = render(wrap(<PreopenPage />));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /SBZ1234A pre-open check/ })[0]);
    expect(nav.push).toHaveBeenCalledWith(`/pre-open?check=${CHECK_ID}`, { scroll: false });

    nav.search = `check=${CHECK_ID}`;
    rerender(wrap(<PreopenPage />));
    const dialog = screen.getByRole('dialog');
    const body = within(dialog).getByTestId('preopen-body');
    expect(within(body).getByRole('region', { name: 'Stage 1 answers' })).toBeTruthy();
    expect(within(body).getByRole('region', { name: 'Prep actions' })).toBeTruthy();
    expect(within(body).getByRole('region', { name: 'Workshop' })).toBeTruthy();
    expect(within(body).getByRole('region', { name: 'Vehicle status' })).toBeTruthy();
  });

  it('closes the drawer by dropping ?check= and keeping the queue state', () => {
    nav.search = `tab=all&q=SBZ&check=${CHECK_ID}`;
    render(wrap(<PreopenPage />));
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[0]);
    expect(nav.push).toHaveBeenCalledWith('/pre-open?tab=all&q=SBZ', { scroll: false });
  });

  it('shows the All tab through the same queue, with the status filter', () => {
    nav.search = 'tab=all';
    render(wrap(<PreopenPage />));
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /SBZ1234A pre-open check/ }).length).toBeGreaterThan(0);
  });

  it('surfaces unlogged vouchers, and "Log it" opens the new check', async () => {
    const NEW_ID = '7d0c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a';
    lists.page = { ...PAGE, unlogged: [{ voucherId: 88, voucherNo: 'VV-0088', plate: 'SKA9X', signedAt: VIEW.submittedAt, createdByName: 'Field Ong' }] };
    fetchMock.mockImplementation(async () => ({ ok: true, status: 201, json: async () => ({ success: true, data: { created: true, checkId: NEW_ID, ref: 'POC-2026-00013' } }) }));
    render(wrap(<PreopenPage />));
    const notice = screen.getByRole('region', { name: 'Signed pre-open checks not logged' });
    fireEvent.click(within(notice).getByRole('button', { name: 'Log it: VV-0088' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(`/pre-open?check=${NEW_ID}`, { scroll: false }));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/pre-open');
    expect(JSON.parse(String(init.body))).toEqual({ voucherId: 88 });
  });
});

describe('PreopenPanel composition', () => {
  const renderPanel = (view: PreopenCheckDetail) => render(wrap(<PreopenPanel view={view} />));
  const sendButton = () => screen.getByRole('button', { name: 'Send to workshop' }) as HTMLButtonElement;

  it('feeds the actions picked in the actions panel to the workshop card', async () => {
    renderPanel(VIEW);
    fireEvent.change(screen.getByRole('textbox', { name: 'Workshop' }), { target: { value: 'Bodyshop A' } });
    expect(sendButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick Rear bumper dent for the workshop' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick Front door (L) · scratch for the workshop' }));
    expect(screen.getByText('2 actions picked')).toBeTruthy();
    expect(sendButton().disabled).toBe(false);
    fireEvent.click(sendButton());
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST') as [string, RequestInit];
    expect(post[0]).toBe(`/api/pre-open/${CHECK_ID}/workshop`);
    expect(JSON.parse(String(post[1].body))).toMatchObject({ actionIds: [A1, A2], workshopName: 'Bodyshop A' });
    await waitFor(() => expect(screen.getByText(/Tick the actions to send/)).toBeTruthy());
  });

  it.each<[CheckStatus, Partial<PreopenCheckDetail>, boolean]>([
    ['IN_PREP', {}, false],
    ['READY_FOR_QC', {}, true],
    ['QC_PASSED', { qcSignedAt: '2026-11-04T12:00:00.000Z', qcSignedByName: 'Qc Lim', suggestedStatus: 'Available' }, true],
    ['CONSUMED', { qcSignedAt: '2026-11-04T12:00:00.000Z', qcSignedByName: 'Qc Lim', suggestedStatus: null }, false],
    ['LAPSED', { suggestedStatus: null }, false],
  ])('on a %s check the QC panel shows: %s', (status, over, shown) => {
    renderPanel(viewAt(status, over));
    expect(screen.queryByRole('region', { name: 'QC sign-off' }) !== null).toBe(shown);
  });

  it('hides the vehicle status card once there is no suggestion (consumed / lapsed)', () => {
    renderPanel(viewAt('CONSUMED', { suggestedStatus: null, qcSignedAt: '2026-11-04T12:00:00.000Z' }));
    expect(screen.queryByRole('region', { name: 'Vehicle status' })).toBeNull();
    cleanup();
    renderPanel(viewAt('QC_PASSED', { suggestedStatus: 'Available', qcSignedAt: '2026-11-04T12:00:00.000Z' }));
    expect(screen.getByRole('region', { name: 'Vehicle status' })).toBeTruthy();
  });

  it('keeps the right column in order: actions → workshop → vehicle status → QC', () => {
    renderPanel(viewAt('READY_FOR_QC', { actions: [action({ id: A1, label: 'Front door (L) · scratch' })] }));
    const work = screen.getByTestId('preopen-work');
    const names = within(work).getAllByRole('region').filter((r) => r.parentElement === work).map((r) => r.getAttribute('aria-label'));
    expect(names).toEqual(['Prep actions', 'Workshop', 'Vehicle status', 'QC sign-off']);
  });

  it('only composes: the panel is short and does no data work of its own', () => {
    const src = readFileSync(join(__dirname, 'PreopenPanel.tsx'), 'utf8');
    expect(src.split('\n').length).toBeLessThan(100);
    expect(src).not.toMatch(/useQuery|useMutation|fetch\(/);
  });
});
