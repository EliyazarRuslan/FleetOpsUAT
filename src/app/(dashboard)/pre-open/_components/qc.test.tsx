// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CheckStatus } from '@/lib/preopen/types';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { PreopenCheckDetail } from '../_lib/api';
import { detailKey, LIST_KEY } from '../_lib/api';

const perms = vi.hoisted(() => ({ allowed: new Set<string>(), canView: true }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));

vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({
    loaded: true, canView: perms.canView, canCreate: false, canEdit: () => false, canDo: (a: string) => perms.allowed.has(a),
  }),
}));

import { signStateOf } from '../_lib/format';
import QcPanel from './QcPanel';

const CHECK_ID = '0b6c1a52-3a0e-4c55-9d0e-6b8d2f3c9a11';
const SIGNED_AT = '2026-11-04T09:30:00.000Z';

const READY = {
  id: CHECK_ID,
  ref: 'POC-2026-00012',
  vehicleNumber: 'SBZ1234A',
  status: 'READY_FOR_QC',
  rowVersion: '0x00000000000007D1',
  actions: [],
  pdfReady: false,
  qcSignedBy: null,
  qcSignedByName: null,
  qcSignedAt: null,
  qcNote: null,
  qcSignState: { ok: true },
} as unknown as PreopenCheckDetail;

const view = (over: Partial<PreopenCheckDetail> & { status?: CheckStatus } = {}): PreopenCheckDetail => ({ ...READY, ...over });

const SIGNED = view({
  status: 'QC_PASSED', pdfReady: true, qcSignedBy: 3, qcSignedByName: 'QC Tan', qcSignedAt: SIGNED_AT,
  qcSignState: { ok: false, reason: 'Not ready for QC' },
});

type Reply = { status?: number; body: unknown };
const fetchMock = vi.fn();
let reply: (url: string, init?: RequestInit) => Reply = () => ({ body: { success: true, data: SIGNED } });

const renderPanel = (v: PreopenCheckDetail = READY) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const utils = render(<QueryClientProvider client={qc}><QcPanel view={v} /></QueryClientProvider>);
  return { qc, ...utils };
};

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
const pickCategory = (n: number, name: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: `Category ${n}` }));
  fireEvent.click(screen.getByRole('option', { name }));
};
const signButton = () => screen.getByRole('button', { name: 'Ready for Delivery' }) as HTMLButtonElement;

beforeEach(() => {
  perms.allowed = new Set(['preopen:qc-sign']);
  perms.canView = true;
  for (const fn of [toastMock, toastMock.success, toastMock.error, toastMock.info, toastMock.warning]) fn.mockReset();
  reply = () => ({ body: { success: true, data: SIGNED } });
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

describe('signStateOf', () => {
  it('is signable only on a READY_FOR_QC check the server says can be signed', () => {
    expect(signStateOf(READY)).toEqual({ signable: true, title: undefined });
    expect(signStateOf(view({ qcSignState: { ok: false, reason: '2 actions not verified' } }))).toEqual({
      signable: false, title: '2 actions not verified',
    });
    expect(signStateOf(view({ status: 'IN_PREP', qcSignState: { ok: true } })).signable).toBe(false);
  });
});

describe('QcPanel — sign-off', () => {
  it('disables Ready for Delivery with the reason as its title until every action is verified', () => {
    renderPanel(view({ qcSignState: { ok: false, reason: '1 actions not verified' } }));
    expect(signButton().disabled).toBe(true);
    expect(signButton().title).toBe('1 actions not verified');
  });

  it('shows why sign-off is disabled as visible text the button is described by', () => {
    renderPanel(view({ qcSignState: { ok: false, reason: '4 actions not verified' } }));
    const reason = screen.getByText('4 actions not verified');
    expect(reason.id).toBeTruthy();
    expect(signButton().getAttribute('aria-describedby')).toBe(reason.id);
  });

  it('shows no reason once the check can be signed', () => {
    renderPanel(view({ qcSignState: { ok: true } }));
    expect(signButton().disabled).toBe(false);
    expect(signButton().getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText(/not verified/)).toBeNull();
  });

  it('confirms with the typed-signature wording, posts PASS and toasts', async () => {
    const { qc } = renderPanel();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    expect(signButton().disabled).toBe(false);
    fireEvent.click(signButton());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(
      'Your name and the time are printed on the QC Log as the QC Lead signature. The PDF is generated now.',
    )).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign off' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe(`/api/pre-open/${CHECK_ID}/qc`);
    expect(bodyOf(posts()[0])).toEqual({ rowVersion: READY.rowVersion, outcome: 'PASS' });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Signed — ready for delivery'));
    expect((qc.getQueryData(detailKey(CHECK_ID)) as PreopenCheckDetail | undefined)?.status).toBe('QC_PASSED');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [LIST_KEY] });
  });

  it('a 409 conflict raises the reload banner and a toast', async () => {
    reply = () => ({ status: 409, body: { success: false, error: 'Someone else changed this check', code: 'CONFLICT' } });
    renderPanel();
    fireEvent.click(signButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sign off' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(screen.getByRole('alert').textContent).toMatch(/Someone else changed this pre-open check/);
  });
});

describe('QcPanel — fail', () => {
  const openForm = () => fireEvent.click(screen.getByRole('button', { name: 'QC fail' }));
  const submit = () => screen.getByRole('button', { name: 'Send back to prep' }) as HTMLButtonElement;

  it('needs a note of at least 10 characters and a complete action row', () => {
    renderPanel();
    openForm();
    expect(submit().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Why it failed'), { target: { value: 'too short' } });
    pickCategory(1, 'Interior');
    fireEvent.change(screen.getByLabelText('Action 1'), { target: { value: 'Vacuum again' } });
    expect(submit().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Why it failed'), { target: { value: 'Boot still dirty and smells' } });
    expect(submit().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Action 1'), { target: { value: '   ' } });
    expect(submit().disabled).toBe(true);
  });

  it('posts FAIL with the note and every action row (added rows can be removed)', async () => {
    reply = () => ({ body: { success: true, data: view({ status: 'QC_FAILED', qcNote: 'Boot still dirty and smells' }) } });
    renderPanel();
    openForm();
    fireEvent.change(screen.getByLabelText('Why it failed'), { target: { value: '  Boot still dirty and smells  ' } });
    pickCategory(1, 'Interior');
    fireEvent.change(screen.getByLabelText('Action 1'), { target: { value: ' Vacuum again ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add another action' }));
    pickCategory(2, 'Kit');
    fireEvent.change(screen.getByLabelText('Action 2'), { target: { value: 'Wrong jack' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add another action' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove action 3' }));
    fireEvent.click(submit());
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(bodyOf(posts()[0])).toEqual({
      rowVersion: READY.rowVersion,
      outcome: 'FAIL',
      note: 'Boot still dirty and smells',
      actions: [{ category: 'INTERIOR', label: 'Vacuum again' }, { category: 'KIT', label: 'Wrong jack' }],
    });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('QC failed — sent back to prep'));
  });

  it('Cancel closes the form without posting', () => {
    renderPanel();
    openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Why it failed')).toBeNull();
    expect(posts()).toHaveLength(0);
  });
});

describe('QcPanel — after signing', () => {
  it('shows who signed and when, and a View QC Log link to the private PDF route', () => {
    renderPanel(SIGNED);
    const dl = screen.getByRole('term').closest('dl') as HTMLElement;
    expect(within(dl).getByText('Signed')).toBeTruthy();
    expect(within(dl).getByText(`QC Tan · ${fmtSgDateTime(SIGNED_AT)}`)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'View QC Log' }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/api/pre-open/${CHECK_ID}/pdf`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.queryByRole('button', { name: 'Ready for Delivery' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'QC fail' })).toBeNull();
  });

  it('hides the link while the PDF is not stored', () => {
    renderPanel(view({ ...SIGNED, pdfReady: false }));
    expect(screen.queryByRole('link', { name: 'View QC Log' })).toBeNull();
  });
});

describe('QcPanel — permissions', () => {
  it('hides sign-off and fail without preopen:qc-sign; viewers get a read-only summary', () => {
    perms.allowed = new Set();
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Ready for Delivery' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'QC fail' })).toBeNull();
    expect(screen.getByText('Waiting for a QC Lead to sign off.')).toBeTruthy();
  });

  it('viewers still see the signature and the QC Log link', () => {
    perms.allowed = new Set();
    renderPanel(SIGNED);
    expect(screen.getByText(`QC Tan · ${fmtSgDateTime(SIGNED_AT)}`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View QC Log' })).toBeTruthy();
  });

  it('renders nothing for a caller without view access', () => {
    perms.allowed = new Set();
    perms.canView = false;
    const { container } = renderPanel(SIGNED);
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing while the check is still in prep', () => {
    const { container } = renderPanel(view({ status: 'IN_PREP' }));
    expect(container.innerHTML).toBe('');
  });
});
