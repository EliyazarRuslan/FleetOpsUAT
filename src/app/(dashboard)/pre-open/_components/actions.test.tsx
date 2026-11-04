// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SELF_VERIFY_MESSAGE } from '@/lib/preopen/actionSchemas';
import type { CheckStatus } from '@/lib/preopen/types';
import type { PreopenCheckDetail } from '../_lib/api';
import { detailKey, LIST_KEY } from '../_lib/api';

const perms = vi.hoisted(() => ({ allowed: new Set<string>() }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));

vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({
    loaded: true, canView: true, canCreate: true, canEdit: () => true, canDo: (a: string) => perms.allowed.has(a),
  }),
}));

import ActionsPanel from './ActionsPanel';

const CHECK_ID = '0b6c1a52-3a0e-4c55-9d0e-6b8d2f3c9a11';
const ME = 7;
const OTHER = 9;

type Action = PreopenCheckDetail['actions'][number];
const action = (over: Partial<Action> & Pick<Action, 'id' | 'label'>): Action => ({
  checkId: CHECK_ID, source: 'DERIVED', category: 'OTHER', fieldRef: null, markIds: [], status: 'OPEN',
  assigneeNote: null, doneNote: null, waiveReason: null, doneBy: null, doneByName: null, doneAt: null,
  verifiedBy: null, verifiedByName: null, verifiedAt: null, workshopJobId: null, sort: 0,
  createdBy: null, createdAt: null, updatedAt: null, ...over,
});

const A_BODY = action({ id: 'a1', label: 'Front door (L) · scratch', category: 'BODYWORK', markIds: ['m1', 'm2'], sort: 1 });
const A_TYRE = action({ id: 'a2', label: 'Front right tyre · replace soon', category: 'TYRES', sort: 2 });
const A_SEAT = action({ id: 'a3', label: 'Shampoo the rear seats', category: 'INTERIOR', source: 'MANUAL', status: 'IN_PROGRESS', sort: 3 });
const A_JACK = action({
  id: 'a4', label: 'Replace the jack', category: 'KIT', source: 'QC', status: 'DONE', doneBy: OTHER, doneByName: 'Ops Lim',
  doneNote: 'New jack fitted', doneAt: '2026-11-04T11:00:00.000Z', assigneeNote: 'Jack was the wrong size', sort: 4,
});
const A_WS = action({ id: 'a5', label: 'Rear bumper respray', category: 'BODYWORK', status: 'IN_PROGRESS', workshopJobId: 'WS-881', sort: 5 });

const VIEW = {
  id: CHECK_ID,
  ref: 'POC-2026-00012',
  vehicleNumber: 'SBZ1234A',
  status: 'IN_PREP',
  rowVersion: '0x00000000000007D1',
  actions: [A_BODY, A_TYRE, A_SEAT, A_JACK, A_WS],
} as unknown as PreopenCheckDetail;

const viewWith = (status: CheckStatus, actions: Action[] = VIEW.actions): PreopenCheckDetail => ({ ...VIEW, status, actions });

const QC_VIEW = viewWith('READY_FOR_QC', [
  action({ id: 'q1', label: 'Wheel alignment', category: 'TYRES', status: 'DONE', doneBy: OTHER, doneByName: 'Ops Lim', doneNote: 'Aligned' }),
  action({ id: 'q2', label: 'Vacuum the boot', category: 'INTERIOR', status: 'DONE', doneBy: ME, doneByName: 'Me Myself', doneNote: 'Done' }),
  action({ id: 'q3', label: 'Wipers', category: 'ELECTRICAL', status: 'WAIVED', doneBy: OTHER, waiveReason: 'Replaced last week, fine', verifiedBy: 3, verifiedByName: 'QC Tan', verifiedAt: '2026-11-04T12:00:00.000Z' }),
]);

type Reply = { status?: number; body: unknown };
const fetchMock = vi.fn();
let reply: (url: string, init?: RequestInit) => Reply = () => ({ body: { success: true, data: VIEW } });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

function Harness({ view, onSelection }: { view: PreopenCheckDetail; onSelection: (ids: string[]) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <ActionsPanel
      view={view}
      selected={selected}
      onSelectionChange={(ids) => {
        setSelected(ids);
        onSelection(ids);
      }}
    />
  );
}

const renderPanel = (view: PreopenCheckDetail = VIEW) => {
  const qc = client();
  qc.setQueryData(['auth-me'], { success: true, data: { id: ME } });
  const onSelection = vi.fn();
  const utils = render(<QueryClientProvider client={qc}><Harness view={view} onSelection={onSelection} /></QueryClientProvider>);
  return { qc, onSelection, ...utils };
};

const rowOf = (label: string): HTMLElement => {
  const li = screen.getByText(label).closest('li');
  if (!li) throw new Error(`no row for ${label}`);
  return li as HTMLElement;
};

const patches = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH');
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;

beforeEach(() => {
  perms.allowed = new Set(['preopen:manage-actions', 'preopen:waive-action', 'preopen:workshop', 'preopen:qc-sign']);
  for (const fn of [toastMock, toastMock.success, toastMock.error, toastMock.info, toastMock.warning]) fn.mockReset();
  reply = () => ({ body: { success: true, data: { ...VIEW, rowVersion: '0x00000000000007D2' } } });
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

describe('ActionsPanel — rows', () => {
  it('groups the actions by category, in vocabulary order', () => {
    renderPanel();
    const groups = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(groups).toEqual(['Bodywork', 'Interior', 'Tyres', 'Kit']);
    const body = screen.getByRole('list', { name: 'Bodywork' });
    expect(within(body).getByText('Front door (L) · scratch')).toBeTruthy();
    expect(within(body).getByText('Rear bumper respray')).toBeTruthy();
  });

  it('shows the status badge and the source on every row', () => {
    renderPanel();
    expect(within(rowOf('Front door (L) · scratch')).getByText('Open')).toBeTruthy();
    expect(within(rowOf('Front door (L) · scratch')).getByText('Derived')).toBeTruthy();
    expect(within(rowOf('Shampoo the rear seats')).getByText('In progress')).toBeTruthy();
    expect(within(rowOf('Shampoo the rear seats')).getByText('Manual')).toBeTruthy();
    expect(within(rowOf('Replace the jack')).getByText('Done')).toBeTruthy();
    expect(within(rowOf('Replace the jack')).getByText('QC send-back')).toBeTruthy();
  });

  it('shows an "n marks" chip on derived bodywork rows only', () => {
    renderPanel();
    expect(within(rowOf('Front door (L) · scratch')).getByText('2 marks')).toBeTruthy();
    expect(within(rowOf('Front right tyre · replace soon')).queryByText(/marks?$/)).toBeNull();
    expect(within(rowOf('Rear bumper respray')).queryByText(/marks?$/)).toBeNull();
  });

  it('shows the QC note, the done note with the doer and the workshop job', () => {
    renderPanel();
    const jack = rowOf('Replace the jack');
    expect(within(jack).getByText(/Jack was the wrong size/)).toBeTruthy();
    expect(within(jack).getByText(/New jack fitted/)).toBeTruthy();
    expect(within(jack).getByText(/Ops Lim/)).toBeTruthy();
    expect(within(rowOf('Rear bumper respray')).getByText(/WS-881/)).toBeTruthy();
  });

  it('says so when the check has no actions', () => {
    renderPanel(viewWith('READY_FOR_QC', []));
    expect(screen.getByText(/No prep actions/)).toBeTruthy();
  });
});

describe('ActionsPanel — prep buttons follow canDo', () => {
  it('offers Start / Done / Waive on open rows, Done / Waive on in-progress rows and Re-open on done rows', () => {
    renderPanel();
    const names = (label: string) => within(rowOf(label)).queryAllByRole('button').map((b) => b.textContent);
    expect(names('Front right tyre · replace soon')).toEqual(['Start', 'Done', 'Waive']);
    expect(names('Shampoo the rear seats')).toEqual(['Done', 'Waive']);
    expect(names('Replace the jack')).toEqual(['Re-open']);
  });

  it('hides Start / Done / Re-open without preopen:manage-actions, and Waive without preopen:waive-action', () => {
    perms.allowed = new Set(['preopen:waive-action']);
    renderPanel();
    expect(within(rowOf('Front right tyre · replace soon')).queryAllByRole('button').map((b) => b.textContent)).toEqual(['Waive']);
    expect(within(rowOf('Replace the jack')).queryAllByRole('button')).toEqual([]);
    cleanup();
    perms.allowed = new Set(['preopen:manage-actions']);
    renderPanel();
    expect(within(rowOf('Front right tyre · replace soon')).queryAllByRole('button').map((b) => b.textContent)).toEqual(['Start', 'Done']);
  });

  it('Start sends the op with the rowVersion and puts the fresh view in the cache', async () => {
    const { qc } = renderPanel();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    fireEvent.click(within(rowOf('Front right tyre · replace soon')).getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0][0]).toBe(`/api/pre-open/${CHECK_ID}/actions/a2`);
    expect(bodyOf(patches()[0])).toEqual({ rowVersion: VIEW.rowVersion, op: 'start' });
    await waitFor(() => expect((qc.getQueryData(detailKey(CHECK_ID)) as PreopenCheckDetail | undefined)?.rowVersion).toBe('0x00000000000007D2'));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [LIST_KEY] });
  });

  it('Done asks what was done (required) and sends it as the note', async () => {
    renderPanel();
    fireEvent.click(within(rowOf('Front right tyre · replace soon')).getByRole('button', { name: 'Done' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Mark done' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '  Tyre swapped  ' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(bodyOf(patches()[0])).toEqual({ rowVersion: VIEW.rowVersion, op: 'done', note: 'Tyre swapped' });
  });

  it('Waive needs a reason of at least 10 characters', async () => {
    renderPanel();
    fireEvent.click(within(rowOf('Front right tyre · replace soon')).getByRole('button', { name: 'Waive' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Waive action' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'too short' } });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Tread fine for a week' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(bodyOf(patches()[0])).toEqual({ rowVersion: VIEW.rowVersion, op: 'waive', note: 'Tread fine for a week' });
  });

  it('Re-open on a done row sends reopen-own', async () => {
    renderPanel();
    fireEvent.click(within(rowOf('Replace the jack')).getByRole('button', { name: 'Re-open' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(bodyOf(patches()[0])).toEqual({ rowVersion: VIEW.rowVersion, op: 'reopen-own' });
  });

  it('shows no buttons, checkboxes or add form once the check is terminal', () => {
    renderPanel(viewWith('QC_PASSED'));
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
  });
});

describe('ActionsPanel — QC review', () => {
  it('shows Verify / Send back only while READY_FOR_QC and only with preopen:qc-sign', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull();
    cleanup();
    renderPanel(QC_VIEW);
    expect(within(rowOf('Wheel alignment')).getByRole('button', { name: 'Verify' })).toBeTruthy();
    expect(within(rowOf('Wheel alignment')).getByRole('button', { name: 'Send back' })).toBeTruthy();
    cleanup();
    perms.allowed = new Set(['preopen:manage-actions']);
    renderPanel(QC_VIEW);
    expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send back' })).toBeNull();
  });

  it('Verify sends the verify op', async () => {
    renderPanel(QC_VIEW);
    fireEvent.click(within(rowOf('Wheel alignment')).getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0][0]).toBe(`/api/pre-open/${CHECK_ID}/actions/q1`);
    expect(bodyOf(patches()[0])).toEqual({ rowVersion: VIEW.rowVersion, op: 'verify' });
  });

  it('disables Verify on an action the user completed, with the separation-of-duties message (Q5)', async () => {
    renderPanel(QC_VIEW);
    const own = rowOf('Vacuum the boot');
    const verify = within(own).getByRole('button', { name: 'Verify' }) as HTMLButtonElement;
    await waitFor(() => expect(verify.disabled).toBe(true));
    expect(verify.title).toBe(SELF_VERIFY_MESSAGE);
    expect(within(own).getByText(SELF_VERIFY_MESSAGE)).toBeTruthy();
    expect((within(rowOf('Wheel alignment')).getByRole('button', { name: 'Verify' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows who verified a verified action and offers no review buttons on it', () => {
    renderPanel(QC_VIEW);
    const wipers = rowOf('Wipers');
    expect(within(wipers).getByText(/Verified by QC Tan/)).toBeTruthy();
    expect(within(wipers).queryAllByRole('button').map((b) => b.textContent)).not.toContain('Verify');
  });

  it('Send back asks what needs redoing and sends qc-reopen with the note', async () => {
    renderPanel(QC_VIEW);
    fireEvent.click(within(rowOf('Wheel alignment')).getByRole('button', { name: 'Send back' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Steering wheel still off-centre' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(bodyOf(patches()[0])).toEqual({ rowVersion: VIEW.rowVersion, op: 'qc-reopen', note: 'Steering wheel still off-centre' });
  });
});

describe('ActionsPanel — errors', () => {
  it('a 409 conflict raises the banner and a toast; Reload refetches the check', async () => {
    reply = (url, init) => (init?.method === 'PATCH'
      ? { status: 409, body: { success: false, error: 'Someone else changed this check — reload it', code: 'CONFLICT' } }
      : { body: { success: true, data: VIEW } });
    const { qc } = renderPanel();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    fireEvent.click(within(rowOf('Front right tyre · replace soon')).getByRole('button', { name: 'Start' }));
    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toMatch(/Someone else changed this pre-open check/);
    expect(toastMock.error).toHaveBeenCalledWith('Someone else changed this check — reload it');
    fireEvent.click(within(banner).getByRole('button', { name: 'Reload' }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: detailKey(CHECK_ID) });
  });

  it('a SELF_VERIFY answer toasts the message without the reload banner', async () => {
    reply = () => ({ status: 409, body: { success: false, error: SELF_VERIFY_MESSAGE, code: 'SELF_VERIFY' } });
    renderPanel(QC_VIEW);
    fireEvent.click(within(rowOf('Wheel alignment')).getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(SELF_VERIFY_MESSAGE));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ActionsPanel — add form', () => {
  it('adds a manual action from a category and a label (max 300)', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Add action' }));
    const label = screen.getByRole('textbox', { name: 'Action' }) as HTMLInputElement;
    expect(label.maxLength).toBe(300);
    const add = screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.click(screen.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(screen.getByRole('option', { name: 'Interior' }));
    fireEvent.change(label, { target: { value: 'Replace the floor mats' } });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/pre-open/${CHECK_ID}/actions`);
    expect((init as RequestInit).method).toBe('POST');
    expect(bodyOf(fetchMock.mock.calls[0])).toEqual({ rowVersion: VIEW.rowVersion, category: 'INTERIOR', label: 'Replace the floor mats' });
  });

  it('is not offered without preopen:manage-actions', () => {
    perms.allowed = new Set(['preopen:qc-sign']);
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Add action' })).toBeNull();
  });
});

describe('ActionsPanel — workshop selection', () => {
  it('offers a checkbox on open / in-progress rows not yet at a workshop, and reports the picked ids', () => {
    const { onSelection } = renderPanel();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(within(rowOf('Rear bumper respray')).queryByRole('checkbox')).toBeNull();
    expect(within(rowOf('Replace the jack')).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(rowOf('Front door (L) · scratch')).getByRole('checkbox'));
    fireEvent.click(within(rowOf('Shampoo the rear seats')).getByRole('checkbox'));
    expect(onSelection).toHaveBeenLastCalledWith(['a1', 'a3']);
    fireEvent.click(within(rowOf('Front door (L) · scratch')).getByRole('checkbox'));
    expect(onSelection).toHaveBeenLastCalledWith(['a3']);
  });

  it('shows no checkboxes without preopen:workshop', () => {
    perms.allowed = new Set(['preopen:manage-actions']);
    renderPanel();
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(document.querySelectorAll('[data-testid="pick-spacer"]')).toHaveLength(0);
  });

  it('gives rows without a checkbox an equal-width spacer so the labels line up', () => {
    renderPanel();
    for (const label of ['Rear bumper respray', 'Replace the jack']) {
      const spacer = rowOf(label).querySelector('[data-testid="pick-spacer"]');
      expect(spacer?.getAttribute('aria-hidden')).toBe('true');
      expect(spacer?.className).toMatch(/size-4/);
    }
    expect(rowOf('Front door (L) · scratch').querySelector('[data-testid="pick-spacer"]')).toBeNull();
    cleanup();
    renderPanel(QC_VIEW);
    expect(document.querySelectorAll('[data-testid="pick-spacer"]')).toHaveLength(0);
  });
});
