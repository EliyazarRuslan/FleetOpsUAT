// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PAGE } from '../fixtures';
import { ASSESSMENT_ID, CONDITION_ID, LIST, ROW_VERSION, VIEW } from './assessmentFixtures';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
const perms = vi.hoisted(() => ({ actions: ['damage:assess', 'damage:approve-raise'] as string[], editStatus: true }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.push }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({
    loaded: true, canView: true, canDo: (a: string) => perms.actions.includes(a), canEdit: () => perms.editStatus,
  }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));

import VehicleChecksPage from '../../page';

type Handler = (url: string, init?: RequestInit) => { status?: number; body: unknown } | undefined;
const fetchMock = vi.fn();
let override: Handler = () => undefined;

function defaultRoute(url: string, init?: RequestInit): { status?: number; body: unknown } {
  const method = init?.method ?? 'GET';
  if (url === '/api/damage-assessments' && method === 'POST') return { status: 201, body: { success: true, data: VIEW } };
  if (url.startsWith('/api/damage-assessments?')) return { body: { success: true, data: LIST } };
  if (url === `/api/damage-assessments/${ASSESSMENT_ID}/workshop`) {
    return { status: 201, body: { success: true, data: { assessment: VIEW, workshopJobId: 'w1', vendor: { ok: true } } } };
  }
  if (url.startsWith(`/api/damage-assessments/${ASSESSMENT_ID}`)) return { body: { success: true, data: VIEW } };
  if (url.startsWith('/api/vendors')) return { body: { success: true, data: [{ id: 'v1', name: 'Bodyshop Vendor' }] } };
  return { body: { success: true, data: PAGE } };
}

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VehicleChecksPage />
    </QueryClientProvider>,
  );

const openDrawer = async () => {
  nav.search = `tab=to-assess&assessment=${ASSESSMENT_ID}`;
  renderPage();
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText('Fuel top-up (2/8 tank)');
  return dialog;
};

const lineItem = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).closest('li') as HTMLElement;

function editLine(dialog: HTMLElement, label: string, amount: string, reason?: string) {
  fireEvent.click(within(dialog).getByRole('button', { name: `Edit ${label}` }));
  const item = lineItem(dialog, label);
  fireEvent.change(within(item).getByLabelText(/^Amount/), { target: { value: amount } });
  if (reason !== undefined) fireEvent.change(within(item).getByLabelText(/^Reason/), { target: { value: reason } });
  return item;
}

const calls = (pred: (url: string, init?: RequestInit) => boolean) =>
  fetchMock.mock.calls.filter(([u, i]) => pred(String(u), i as RequestInit | undefined));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', '1');
  nav.search = '';
  nav.push.mockReset();
  perms.actions = ['damage:assess', 'damage:approve-raise'];
  perms.editStatus = true;
  toastMock.mockReset();
  toastMock.error.mockReset();
  toastMock.success.mockReset();
  toastMock.info.mockReset();
  override = () => undefined;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const r = override(url, init) ?? defaultRoute(url, init);
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Vehicle checks — damage assessment tabs', () => {
  it('flag off: the page is unchanged (no tabs, no assessment calls)', async () => {
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', '');
    renderPage();
    await screen.findByRole('table');
    expect(screen.queryByRole('tablist', { name: 'Vehicle checks sections' })).toBeNull();
    expect(calls((u) => u.includes('damage-assessments'))).toHaveLength(0);
  });

  it('shows the tabs with badge counts; checks stay the first tab', async () => {
    renderPage();
    const tablist = await screen.findByRole('tablist', { name: 'Vehicle checks sections' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['All checks', 'To assess', 'Needs manager', 'Assessments']);
    await waitFor(() => expect(within(tablist).getByRole('tab', { name: /To assess/ }).textContent).toBe('To assess3'));
    expect(within(tablist).getByRole('tab', { name: /Needs manager/ }).textContent).toBe('Needs manager1');
    expect(within(tablist).getByRole('tab', { name: /Assessments/ }).textContent).toBe('Assessments4');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByLabelText('Plate')).toBeTruthy();
    fireEvent.click(within(tablist).getByRole('tab', { name: /To assess/ }));
    expect(nav.push).toHaveBeenLastCalledWith('/vehicle-checks?tab=to-assess', { scroll: false });
  });

  it('hides "Needs manager" without damage:approve-raise, and all tabs without either action', async () => {
    perms.actions = ['damage:assess'];
    const { unmount } = renderPage();
    const tablist = await screen.findByRole('tablist', { name: 'Vehicle checks sections' });
    expect(within(tablist).queryByRole('tab', { name: /Needs manager/ })).toBeNull();
    unmount();
    perms.actions = [];
    renderPage();
    await screen.findByRole('table');
    expect(screen.queryByRole('tablist', { name: 'Vehicle checks sections' })).toBeNull();
  });

  it('To assess: lists the check-in and opening it creates the assessment', async () => {
    nav.search = 'tab=to-assess';
    renderPage();
    const button = await screen.findAllByRole('button', { name: 'Open details for SNB4821K assessment' });
    expect(screen.getAllByText('3 new marks · −2/8 fuel · Dirty').length).toBeGreaterThan(0);
    fireEvent.click(button[0]);
    await waitFor(() => expect(nav.push).toHaveBeenLastCalledWith(`/vehicle-checks?tab=to-assess&assessment=${ASSESSMENT_ID}`, { scroll: false }));
    const [, init] = calls((u, i) => u === '/api/damage-assessments' && i?.method === 'POST')[0];
    expect(JSON.parse(String(init?.body))).toEqual({ conditionId: CONDITION_ID });
  });
});

describe('Assessment drawer', () => {
  it('shows evidence, grouped lines, price-needed badge and live totals', async () => {
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('heading', { name: 'SNB4821K' })).toBeTruthy();
    expect(within(dialog).getByText(/DMG-2026-00012/)).toBeTruthy();
    expect(within(dialog).getByText('Walk-around · Fuel / EV gauge')).toBeTruthy();
    expect(within(dialog).getByText('Bodywork')).toBeTruthy();
    expect(within(lineItem(dialog, 'Cleaning')).getByText('Price needed')).toBeTruthy();
    expect(within(dialog).getByLabelText('Panel for mark 3')).toBeTruthy();
    expect(within(dialog).getByTestId('total-subtotal').textContent).toBe('SGD 330.00');
    expect(within(dialog).getByTestId('total-gst').textContent).toBe('SGD 29.70');
    expect(within(dialog).getByTestId('total-total').textContent).toBe('SGD 359.70');
  });

  it('lowering a line needs a reason, then totals update live', async () => {
    const dialog = await openDrawer();
    const item = editLine(dialog, 'Fuel top-up (2/8 tank)', '20');
    const apply = within(item).getByRole('button', { name: 'Apply' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(within(item).getByText(/Below the rate card/)).toBeTruthy();
    fireEvent.change(within(item).getByLabelText(/^Reason/), { target: { value: 'Goodwill' } });
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(within(dialog).getByText('Reason: Goodwill')).toBeTruthy();
    expect(within(lineItem(dialog, 'Fuel top-up (2/8 tank)')).getByText('Lowered')).toBeTruthy();
    expect(within(dialog).getByTestId('total-subtotal').textContent).toBe('SGD 320.00');
    expect(within(dialog).getByTestId('total-gst').textContent).toBe('SGD 28.80');
    expect(within(dialog).getByTestId('total-total').textContent).toBe('SGD 348.80');
  });

  it('raising an engine-priced line shows the manager notice; pricing a "price needed" line does not', async () => {
    const dialog = await openDrawer();
    const item = editLine(dialog, 'Dent repair (1 panel)', '250', 'Deep crease');
    expect(within(item).getByText(/needs manager approval/)).toBeTruthy();
    fireEvent.click(within(item).getByRole('button', { name: 'Apply' }));
    expect(within(lineItem(dialog, 'Dent repair (1 panel)')).getByText('Needs manager')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save & send to manager' })).toBeTruthy();

    const cleaning = editLine(dialog, 'Cleaning', '80');
    expect(within(cleaning).getByText(/pricing it is not a raise/)).toBeTruthy();
    expect((within(cleaning).getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('adding a manual line warns it needs a manager', async () => {
    const dialog = await openDrawer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add manual charge' }));
    expect(within(dialog).getByText(/manual charge above SGD 0\.00 needs manager approval/i)).toBeTruthy();
  });

  it('removing a line asks for a reason', async () => {
    const dialog = await openDrawer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Scratch repair (1 panel)' }));
    const confirm = await screen.findByRole('dialog', { name: /Remove "Scratch repair/ });
    const button = within(confirm).getByRole('button', { name: 'Remove line' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Pre-existing' } });
    fireEvent.click(button);
    expect(await within(dialog).findByText('Reason: Pre-existing')).toBeTruthy();
    expect(within(dialog).getByTestId('total-subtotal').textContent).toBe('SGD 230.00');
  });

  it('save sends the full desired state with the rowVersion', async () => {
    const dialog = await openDrawer();
    fireEvent.click(within(editLine(dialog, 'Fuel top-up (2/8 tank)', '20', 'Goodwill')).getByRole('button', { name: 'Apply' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls((_, i) => i?.method === 'PATCH')).toHaveLength(1));
    const [url, init] = calls((_, i) => i?.method === 'PATCH')[0];
    expect(url).toBe(`/api/damage-assessments/${ASSESSMENT_ID}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      rowVersion: ROW_VERSION, priceTable: 'ASIAN', mileageAllowanceKm: null, panelBeatingPanelIds: [], panelOverrides: {},
      lineEdits: [{ lineKey: 'FUEL', amount: 20, reason: 'Goodwill' }], manualLines: [], removedLines: [], stickerPanels: null,
    });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Saved'));
  });

  it('409 on save: toast + reload prompt that refetches', async () => {
    override = (url, init) => (init?.method === 'PATCH'
      ? { status: 409, body: { success: false, error: 'Someone else changed this assessment — reload it and try again', code: 'CONFLICT' } }
      : undefined);
    const dialog = await openDrawer();
    fireEvent.click(within(editLine(dialog, 'Fuel top-up (2/8 tank)', '20', 'Goodwill')).getByRole('button', { name: 'Apply' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toMatch(/Someone else changed this assessment/);
    expect(toastMock.error).toHaveBeenCalledWith('Someone else changed this assessment — reload it and try again');
    const gets = () => calls((u, i) => u === `/api/damage-assessments/${ASSESSMENT_ID}` && !i?.method).length;
    const before = gets();
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(gets()).toBe(before + 1));
  });

  it('closing with unsaved changes asks first', async () => {
    const dialog = await openDrawer();
    fireEvent.click(within(editLine(dialog, 'Fuel top-up (2/8 tank)', '20', 'Goodwill')).getByRole('button', { name: 'Apply' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Discard changes?')).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('manager: approve / send back only with damage:approve-raise', async () => {
    const pending = { ...VIEW, status: 'PENDING_MANAGER' as const, needsManager: true };
    override = (url, init) => (url === `/api/damage-assessments/${ASSESSMENT_ID}` && !init?.method ? { body: { success: true, data: pending } } : undefined);
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('button', { name: 'Send back' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve raise' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/approve'))).toHaveLength(1));
    expect(JSON.parse(String(calls((u) => u.endsWith('/approve'))[0][1]?.body))).toEqual({ rowVersion: ROW_VERSION });
    cleanup();

    perms.actions = ['damage:assess'];
    const again = await openDrawer();
    expect(within(again).queryByRole('button', { name: 'Approve raise' })).toBeNull();
    expect(within(again).queryByRole('button', { name: 'Send back' })).toBeNull();
  });

  it('manager send back posts the note', async () => {
    const pending = { ...VIEW, status: 'PENDING_MANAGER' as const, needsManager: true };
    override = (url, init) => (url === `/api/damage-assessments/${ASSESSMENT_ID}` && !init?.method ? { body: { success: true, data: pending } } : undefined);
    const dialog = await openDrawer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    const confirm = await screen.findByRole('dialog', { name: /Send DMG-2026-00012 back/ });
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Use the workshop quote' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Send back' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/send-back'))).toHaveLength(1));
    expect(JSON.parse(String(calls((u) => u.endsWith('/send-back'))[0][1]?.body))).toEqual({ rowVersion: ROW_VERSION, note: 'Use the workshop quote' });
  });
});

describe('Assessment drawer — settle (M4)', () => {
  const SETTLE_PERMS = ['damage:assess', 'damage:send', 'damage:outcome', 'check-in', 'status-change'];
  const serve = (over: Partial<typeof VIEW>) => {
    const v = { ...VIEW, ...over };
    override = (url) => {
      if (url === `/api/damage-assessments/${ASSESSMENT_ID}/workshop`) {
        return { status: 201, body: { success: true, data: { assessment: v, workshopJobId: 'w1', vendor: { ok: true } } } };
      }
      return url.startsWith(`/api/damage-assessments/${ASSESSMENT_ID}`) ? { body: { success: true, data: v } } : undefined;
    };
  };
  const ready = { status: 'READY' as const, canSign: true, recomputed: { ...VIEW.recomputed, coarseMarkIds: [], totals: { ...VIEW.recomputed.totals, priceNeeded: false } } };
  const signed = { ...ready, signedAt: '2026-10-26T04:00:00.000Z', signedByName: 'Siti Rahman', pdfReady: true, editable: true };
  const sent = { ...signed, status: 'SENT' as const, editable: false, sentAt: '2026-10-26T05:00:00.000Z', sentTo: ['ops@acme.sg'],
    charge: { id: 'c1', ref: 'CC-20261026-0004', status: 'DRAFT' } };
  const body = (suffix: string) => JSON.parse(String(calls((u) => u.endsWith(suffix))[0][1]?.body));

  beforeEach(() => { perms.actions = SETTLE_PERMS; });

  it('READY + signable: Sign asks first, then posts the rowVersion', async () => {
    serve(ready);
    const dialog = await openDrawer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    const confirm = await screen.findByRole('dialog', { name: /Sign DMG-2026-00012/ });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Sign settlement' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/sign'))).toHaveLength(1));
    expect(body('/sign')).toEqual({ rowVersion: ROW_VERSION });
  });

  it('no damage:send → no Sign button', async () => {
    perms.actions = ['damage:assess'];
    serve(ready);
    const dialog = await openDrawer();
    expect(within(dialog).queryByRole('button', { name: 'Sign' })).toBeNull();
  });

  it('signed: View PDF + send dialog prefilled with the customer email; bad emails are refused', async () => {
    serve(signed);
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('link', { name: 'View PDF' }).getAttribute('href')).toBe(`/api/damage-assessments/${ASSESSMENT_ID}/pdf`);
    expect(within(dialog).getByText('Signed — ready to send.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to customer' }));
    const send = await screen.findByRole('dialog', { name: /Send DMG-2026-00012 to the customer/ });
    expect((within(send).getByLabelText(/^To/) as HTMLInputElement).value).toBe('ops@acme.sg');
    fireEvent.change(within(send).getByLabelText(/^Cc/), { target: { value: 'not-an-email' } });
    fireEvent.click(within(send).getByRole('button', { name: 'Send email' }));
    expect(await within(send).findByText('Not an email: not-an-email')).toBeTruthy();
    expect(calls((u) => u.endsWith('/send'))).toHaveLength(0);
    fireEvent.change(within(send).getByLabelText(/^Cc/), { target: { value: 'fin@acme.sg; boss@acme.sg' } });
    fireEvent.change(within(send).getByLabelText(/^Message/), { target: { value: 'Photos attached' } });
    fireEvent.click(within(send).getByRole('button', { name: 'Send email' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/send'))).toHaveLength(1));
    expect(body('/send')).toEqual({ rowVersion: ROW_VERSION, to: ['ops@acme.sg'], cc: ['fin@acme.sg', 'boss@acme.sg'], message: 'Photos attached' });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Sent — a draft customer charge was raised'));
  });

  it('SENT: settlement card, waive needs a note and posts it', async () => {
    serve(sent);
    const dialog = await openDrawer();
    expect(within(dialog).getByText(/CC-20261026-0004/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Waive' }));
    const confirm = await screen.findByRole('dialog', { name: 'Waive this settlement?' });
    const go = within(confirm).getByRole('button', { name: 'Waive' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Goodwill' } });
    fireEvent.click(go);
    await waitFor(() => expect(calls((u) => u.endsWith('/outcome'))).toHaveLength(1));
    expect(body('/outcome')).toEqual({ rowVersion: ROW_VERSION, outcome: 'WAIVED', note: 'Goodwill' });
  });

  it('SENT without damage:outcome → no outcome buttons', async () => {
    perms.actions = ['damage:assess'];
    serve(sent);
    const dialog = await openDrawer();
    expect(within(dialog).queryByRole('button', { name: 'Accepted' })).toBeNull();
  });

  it('vehicle status card: confirm the suggestion; start a workshop job with a vendor', async () => {
    serve(sent);
    const dialog = await openDrawer();
    expect(within(dialog).getByText('Suggested: Pending Repair')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm status' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/vehicle-status'))).toHaveLength(1));
    expect(body('/vehicle-status')).toEqual({ rowVersion: ROW_VERSION, status: 'Pending Repair' });

    fireEvent.change(within(dialog).getByLabelText('Workshop'), { target: { value: 'Bodyshop A' } });
    await waitFor(() => expect(calls((u) => u.startsWith('/api/vendors'))).toHaveLength(1));
    fireEvent.click(within(dialog).getByRole('combobox', { name: /Vendor/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Bodyshop Vendor' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start workshop job' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/workshop'))).toHaveLength(1));
    expect(body('/workshop')).toEqual({ rowVersion: ROW_VERSION, workshopName: 'Bodyshop A', vendorId: 'v1' });
  });

  it('no availability status permission → confirm disabled', async () => {
    perms.editStatus = false;
    serve(sent);
    const dialog = await openDrawer();
    expect((within(dialog).getByRole('button', { name: 'Confirm status' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Assessment drawer — M5 review fixes', () => {
  const serve = (over: Partial<typeof VIEW>) => {
    const v = { ...VIEW, ...over };
    override = (url) => (url.startsWith(`/api/damage-assessments/${ASSESSMENT_ID}`) ? { body: { success: true, data: v } } : undefined);
  };
  const priced = { ...VIEW.recomputed, totals: { ...VIEW.recomputed.totals, priceNeeded: false } };
  const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole('button', { name }) as HTMLButtonElement;
  const saveBody = () => JSON.parse(String(calls((_, i) => i?.method === 'PATCH')[0][1]?.body));

  it('#1: an unassigned broad mark disables Mark ready with the reason and flags its panel picker', async () => {
    serve({ canSign: true, recomputed: priced });
    const dialog = await openDrawer();
    expect(button(dialog, 'Mark ready').disabled).toBe(true);
    expect(button(dialog, 'Mark ready').title).toMatch(/Choose the panel for mark 3/);
    expect(within(dialog).getByText(/Not billed until it has a panel/)).toBeTruthy();
  });

  it('#1: Sign is disabled while a broad mark has no panel', async () => {
    perms.actions = ['damage:assess', 'damage:send'];
    serve({ status: 'READY', canSign: true, recomputed: priced });
    const dialog = await openDrawer();
    expect(button(dialog, 'Sign').disabled).toBe(true);
    expect(button(dialog, 'Sign').title).toMatch(/Choose the panel for mark 3/);
  });

  it('#2: out of date (rate card changed): Save is enabled with no edits and reprices', async () => {
    serve({ status: 'READY', recomputed: { ...priced, outOfDate: true } });
    const dialog = await openDrawer();
    expect(button(dialog, 'Save').disabled).toBe(false);
    fireEvent.click(button(dialog, 'Save'));
    await waitFor(() => expect(calls((_, i) => i?.method === 'PATCH')).toHaveLength(1));
  });

  it('#4: logo sticker removal panels go into the save body', async () => {
    const dialog = await openDrawer();
    fireEvent.click(within(dialog).getByRole('combobox', { name: /Logo sticker removal — panels/ }));
    fireEvent.click(await screen.findByRole('option', { name: '3 panels' }));
    fireEvent.click(button(dialog, 'Save'));
    await waitFor(() => expect(calls((_, i) => i?.method === 'PATCH')).toHaveLength(1));
    expect(saveBody().stickerPanels).toBe(3);
  });

  it('#7: no customer: a warning and a customer code field that goes into the save body', async () => {
    serve({ customerMissing: true, customerCode: null, customerName: null });
    const dialog = await openDrawer();
    expect(within(dialog).getByText(/No customer is linked to this agreement/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Customer code/), { target: { value: 'C042' } });
    fireEvent.click(button(dialog, 'Save'));
    await waitFor(() => expect(calls((_, i) => i?.method === 'PATCH')).toHaveLength(1));
    expect(saveBody().customerCode).toBe('C042');
  });

  it('#11: NO_CHARGE: Reopen posts the rowVersion', async () => {
    serve({ status: 'NO_CHARGE', editable: false, recomputed: { ...VIEW.recomputed, lines: [], coarseMarkIds: [] } });
    nav.search = `tab=to-assess&assessment=${ASSESSMENT_ID}`;
    renderPage();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(calls((u) => u.endsWith('/reopen'))).toHaveLength(1));
    expect(JSON.parse(String(calls((u) => u.endsWith('/reopen'))[0][1]?.body))).toEqual({ rowVersion: ROW_VERSION });
  });

  it('D2: pricing a "price needed" line above $300 needs a reason and a manager', async () => {
    const dialog = await openDrawer();
    const cleaning = editLine(dialog, 'Cleaning', '450');
    expect(within(cleaning).getByText(/needs manager approval/)).toBeTruthy();
    expect(button(cleaning, 'Apply').disabled).toBe(true);
    fireEvent.change(within(cleaning).getByLabelText(/^Reason/), { target: { value: 'Biohazard clean' } });
    fireEvent.click(button(cleaning, 'Apply'));
    expect(within(lineItem(dialog, 'Cleaning')).getByText('Needs manager')).toBeTruthy();
  });
});
