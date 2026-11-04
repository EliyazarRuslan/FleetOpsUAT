// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CheckStatus } from '@/lib/preopen/types';
import type { PreopenCheckDetail } from '../_lib/api';
import { detailKey } from '../_lib/api';

/** module → granted actions; `fields` = vehicle-availability fields the caller may edit. */
const perms = vi.hoisted(() => ({ actions: {} as Record<string, Set<string>>, fields: new Set<string>() }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));

vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: (module: string) => ({
    loaded: true,
    canView: true,
    canCreate: true,
    canEdit: (field?: string) => module === 'vehicle-availability' && field !== undefined && perms.fields.has(field),
    canDo: (a: string) => perms.actions[module]?.has(a) ?? false,
  }),
}));

import WorkshopSend from './WorkshopSend';
import PreopenVehicleStatusCard from './PreopenVehicleStatusCard';

const CHECK_ID = '0b6c1a52-3a0e-4c55-9d0e-6b8d2f3c9a11';
const A1 = '1f0c2d1e-6a3b-4c1d-8e2f-0a1b2c3d4e51';
const A2 = '1f0c2d1e-6a3b-4c1d-8e2f-0a1b2c3d4e52';

type Action = PreopenCheckDetail['actions'][number];
const action = (over: Partial<Action> & Pick<Action, 'id' | 'label'>): Action => ({
  checkId: CHECK_ID, source: 'DERIVED', category: 'BODYWORK', fieldRef: null, markIds: [], status: 'OPEN',
  assigneeNote: null, doneNote: null, waiveReason: null, doneBy: null, doneByName: null, doneAt: null,
  verifiedBy: null, verifiedByName: null, verifiedAt: null, workshopJobId: null, sort: 0,
  createdBy: null, createdAt: null, updatedAt: null, ...over,
});

const VIEW = {
  id: CHECK_ID,
  ref: 'POC-2026-00012',
  vehicleNumber: 'SBZ1234A',
  status: 'IN_PREP',
  rowVersion: '0x00000000000007D1',
  suggestedStatus: 'Pending QC',
  confirmedStatus: null,
  actions: [action({ id: A1, label: 'Front door (L) · scratch' }), action({ id: A2, label: 'Rear bumper dent', sort: 1 })],
} as unknown as PreopenCheckDetail;
const FRESH = { ...VIEW, rowVersion: '0x00000000000007D2' };

const viewWith = (over: Partial<PreopenCheckDetail>): PreopenCheckDetail => ({ ...VIEW, ...over });

type Reply = { status?: number; body: unknown };
const fetchMock = vi.fn();
let reply: (url: string, init?: RequestInit) => Reply = () => ({ body: { success: true, data: FRESH } });

const VENDORS = [{ id: 'v-1', name: 'Bodyshop Ace' }, { id: 'v-2', name: 'Panel Pro' }];

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

function renderWith(node: React.ReactElement) {
  const qc = client();
  const utils = render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
  return { qc, ...utils };
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;

beforeEach(() => {
  perms.actions = {
    'pre-open': new Set(['preopen:workshop', 'preopen:manage-actions']),
    workshop: new Set(['check-in', 'status-change']),
  };
  perms.fields = new Set(['status']);
  for (const fn of [toastMock, toastMock.success, toastMock.error, toastMock.info, toastMock.warning]) fn.mockReset();
  reply = (url) => (url.startsWith('/api/vendors')
    ? { body: { success: true, data: VENDORS } }
    : { body: { success: true, data: FRESH } });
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

const sentReply = (vendor: unknown) => (url: string): Reply => (url.startsWith('/api/vendors')
  ? { body: { success: true, data: VENDORS } }
  : { status: 201, body: { success: true, data: { check: FRESH, workshopJobId: 'WS-901', vendor } } });

const typeWorkshop = (name: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Workshop' }), { target: { value: name } });
async function pickVendor(name: string) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Vendor (optional)' }));
  fireEvent.click(await screen.findByRole('option', { name }));
}
const sendButton = () => screen.getByRole('button', { name: 'Send to workshop' }) as HTMLButtonElement;

describe('WorkshopSend', () => {
  it('needs at least one selected action', () => {
    renderWith(<WorkshopSend view={VIEW} selected={[]} />);
    typeWorkshop('Bodyshop A');
    expect(sendButton().disabled).toBe(true);
    expect(screen.getByText(/Tick the actions to send/)).toBeTruthy();
  });

  it('needs a workshop name', () => {
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    expect(sendButton().disabled).toBe(true);
    typeWorkshop('  ');
    expect(sendButton().disabled).toBe(true);
  });

  it('sends the picked actions with the rowVersion and settles the drawer cache', async () => {
    reply = sentReply(null);
    const onSent = vi.fn();
    const { qc } = renderWith(<WorkshopSend view={VIEW} selected={[A1, A2]} onSent={onSent} />);
    expect(screen.getByText('2 actions picked')).toBeTruthy();
    typeWorkshop(' Bodyshop A ');
    fireEvent.click(sendButton());
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Workshop job WS-901 started'));
    const [call] = posts();
    expect(call[0]).toBe(`/api/pre-open/${CHECK_ID}/workshop`);
    expect(bodyOf(call)).toEqual({ rowVersion: VIEW.rowVersion, actionIds: [A1, A2], workshopName: 'Bodyshop A' });
    expect(qc.getQueryData(detailKey(CHECK_ID))).toEqual(FRESH);
    expect(onSent).toHaveBeenCalled();
  });

  it('ignores picked ids that are no longer sendable', async () => {
    reply = sentReply(null);
    const view = viewWith({ actions: [VIEW.actions[0], { ...VIEW.actions[1], workshopJobId: 'WS-1', status: 'IN_PROGRESS' }] });
    renderWith(<WorkshopSend view={view} selected={[A1, A2]} />);
    typeWorkshop('Bodyshop A');
    fireEvent.click(sendButton());
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(bodyOf(posts()[0]).actionIds).toEqual([A1]);
  });

  it('offers the workshop vendors and sends the chosen vendor', async () => {
    reply = sentReply({ ok: true, result: {} });
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    typeWorkshop('Bodyshop A');
    await pickVendor('Panel Pro');
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/vendors?type=WORKSHOP')).toBe(true);
    fireEvent.click(sendButton());
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Workshop job WS-901 started and sent to Panel Pro for a quote'));
    expect(bodyOf(posts()[0]).vendorId).toBe('v-2');
  });

  it('warns when the vendor release fails (the job still started)', async () => {
    reply = sentReply({ ok: false, error: 'Vendor portal is down' });
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    typeWorkshop('Bodyshop A');
    await pickVendor('Bodyshop Ace');
    fireEvent.click(sendButton());
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith('Workshop job WS-901 started — Vendor portal is down'));
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('hides the vendor picker without workshop status-change', () => {
    perms.actions.workshop = new Set(['check-in']);
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    expect(screen.queryByRole('combobox', { name: 'Vendor (optional)' })).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/vendors'))).toBe(false);
  });

  it('offers "Link to job <id>" on WORKSHOP_ACTIVE and resends with linkJobId only', async () => {
    let first = true;
    reply = (url) => {
      if (url.startsWith('/api/vendors')) return { body: { success: true, data: VENDORS } };
      if (first) {
        first = false;
        return { status: 409, body: { success: false, code: 'WORKSHOP_ACTIVE', error: 'SBZ1234A already has an active workshop job', workshopJobId: 'WS-77' } };
      }
      return { status: 201, body: { success: true, data: { check: FRESH, workshopJobId: 'WS-77', vendor: null } } };
    };
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    typeWorkshop('Bodyshop A');
    await pickVendor('Bodyshop Ace');
    fireEvent.click(sendButton());
    const link = await screen.findByRole('button', { name: 'Link to job WS-77' });
    expect(toastMock.error).not.toHaveBeenCalled();
    fireEvent.click(link);
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Linked to workshop job WS-77'));
    const second = bodyOf(posts()[1]);
    expect(second).toEqual({ rowVersion: VIEW.rowVersion, actionIds: [A1], workshopName: 'Bodyshop A', linkJobId: 'WS-77' });
  });

  it('a raced WORKSHOP_ACTIVE (after the claim) links with the version the server answered with', async () => {
    const BUMPED = '0x00000000000009A1';
    let first = true;
    reply = (url) => {
      if (url.startsWith('/api/vendors')) return { body: { success: true, data: VENDORS } };
      if (first) {
        first = false;
        return { status: 409, body: { success: false, code: 'WORKSHOP_ACTIVE', error: 'SBZ1234A already has an active workshop job', workshopJobId: 'WS-78', rowVersion: BUMPED } };
      }
      return { status: 201, body: { success: true, data: { check: FRESH, workshopJobId: 'WS-78', vendor: null } } };
    };
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    typeWorkshop('Bodyshop A');
    fireEvent.click(sendButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Link to job WS-78' }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Linked to workshop job WS-78'));
    expect(bodyOf(posts()[1])).toEqual({ rowVersion: BUMPED, actionIds: [A1], workshopName: 'Bodyshop A', linkJobId: 'WS-78' });
  });

  it('toasts any other failure', async () => {
    reply = (url) => (url.startsWith('/api/vendors')
      ? { body: { success: true, data: VENDORS } }
      : { status: 409, body: { success: false, code: 'CONFLICT', error: 'Someone else changed this check' } });
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    typeWorkshop('Bodyshop A');
    fireEvent.click(sendButton());
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Someone else changed this check'));
    expect(screen.queryByRole('button', { name: /^Link to job/ })).toBeNull();
  });

  it('explains when the caller lacks workshop check-in', () => {
    perms.actions.workshop = new Set();
    renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    expect(screen.getByText('Sending to a workshop needs Workshop check-in permission.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send to workshop' })).toBeNull();
  });

  it('renders nothing without preopen:workshop, on a terminal check, or with nothing left to send', () => {
    perms.actions['pre-open'] = new Set(['preopen:manage-actions']);
    const { container, unmount } = renderWith(<WorkshopSend view={VIEW} selected={[A1]} />);
    expect(container.innerHTML).toBe('');
    unmount();
    perms.actions['pre-open'] = new Set(['preopen:workshop']);
    const lapsed = renderWith(<WorkshopSend view={viewWith({ status: 'LAPSED' as CheckStatus })} selected={[A1]} />);
    expect(lapsed.container.innerHTML).toBe('');
    lapsed.unmount();
    const allDone = viewWith({ actions: VIEW.actions.map((a) => ({ ...a, status: 'DONE' as const })) });
    expect(renderWith(<WorkshopSend view={allDone} selected={[]} />).container.innerHTML).toBe('');
  });
});

const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;
const confirmButton = () => screen.getByRole('button', { name: 'Confirm status' }) as HTMLButtonElement;
const HELPER = 'Setting Available clears any replacement cover on this vehicle.';

describe('PreopenVehicleStatusCard', () => {
  it('offers Pending QC and Available with the suggestion picked and badged', () => {
    renderWith(<PreopenVehicleStatusCard view={VIEW} />);
    expect(screen.getByText('Suggested: Pending QC')).toBeTruthy();
    expect(radio('Pending QC').checked).toBe(true);
    expect(radio('Available').checked).toBe(false);
    expect(screen.queryByText(HELPER)).toBeNull();
  });

  it('warns that Available clears replacement cover', () => {
    renderWith(<PreopenVehicleStatusCard view={VIEW} />);
    fireEvent.click(radio('Available'));
    expect(screen.getByText(HELPER)).toBeTruthy();
  });

  it('shows the helper when Available is the suggestion (QC passed)', () => {
    renderWith(<PreopenVehicleStatusCard view={viewWith({ status: 'QC_PASSED', suggestedStatus: 'Available' })} />);
    expect(screen.getByText('Suggested: Available')).toBeTruthy();
    expect(radio('Available').checked).toBe(true);
    expect(screen.getByText(HELPER)).toBeTruthy();
  });

  it('confirms the picked status with the rowVersion and settles the drawer cache', async () => {
    const { qc } = renderWith(<PreopenVehicleStatusCard view={VIEW} />);
    fireEvent.click(radio('Available'));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('SBZ1234A set to Available'));
    const [call] = posts();
    expect(call[0]).toBe(`/api/pre-open/${CHECK_ID}/vehicle-status`);
    expect(bodyOf(call)).toEqual({ rowVersion: VIEW.rowVersion, status: 'Available' });
    expect(qc.getQueryData(detailKey(CHECK_ID))).toEqual(FRESH);
  });

  it('shows the confirmed status', () => {
    renderWith(<PreopenVehicleStatusCard view={viewWith({ confirmedStatus: 'Pending QC' })} />);
    expect(screen.getByText('Confirmed:')).toBeTruthy();
    expect(screen.getAllByText('Pending QC').length).toBeGreaterThan(1);
  });

  it('is disabled without the vehicle-availability status field', () => {
    perms.fields = new Set();
    renderWith(<PreopenVehicleStatusCard view={VIEW} />);
    expect(radio('Pending QC').matches(':disabled')).toBe(true);
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().title).toBe('You cannot edit the vehicle availability status');
  });

  it('is disabled without preopen:manage-actions', () => {
    perms.actions['pre-open'] = new Set(['preopen:workshop']);
    renderWith(<PreopenVehicleStatusCard view={VIEW} />);
    expect(confirmButton().disabled).toBe(true);
  });

  it('toasts a refusal such as NOT_ON_REGISTER', async () => {
    reply = () => ({ status: 409, body: { success: false, code: 'NOT_ON_REGISTER', error: 'SBZ1234A is not on the availability register' } });
    renderWith(<PreopenVehicleStatusCard view={VIEW} />);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('SBZ1234A is not on the availability register'));
  });

  it('renders nothing once the check no longer sets the status (consumed or lapsed)', () => {
    const { container } = renderWith(<PreopenVehicleStatusCard view={viewWith({ status: 'CONSUMED', suggestedStatus: null })} />);
    expect(container.innerHTML).toBe('');
  });
});
