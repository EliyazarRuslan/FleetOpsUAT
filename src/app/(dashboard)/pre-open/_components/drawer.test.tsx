// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PreopenCheckDetail } from '../_lib/api';
import { detailKey } from '../_lib/api';
import { PREOPEN_TITLE_ID } from '../_lib/format';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const perms = vi.hoisted(() => ({ vehicleChecks: true }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(''),
  useRouter: () => ({ push: nav.push, replace: nav.push }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: (module: string) => {
    const canView = module === 'vehicle-checks' ? perms.vehicleChecks : true;
    return { loaded: true, canView, canCreate: canView, canEdit: () => canView, canDo: () => canView };
  },
}));

import PreopenDrawer from './PreopenDrawer';
import Stage1Evidence from './Stage1Evidence';

const CHECK_ID = '0b6c1a52-3a0e-4c55-9d0e-6b8d2f3c9a11';
const OTHER_ID = '9d2e4f60-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CONDITION_ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';

const field = (key: string, label: string, value: string | null, detail: string | null = null) => ({ key, label, value, detail });

const STAGE1: NonNullable<PreopenCheckDetail['stage1']> = {
  condition: {
    id: CONDITION_ID, voucherId: 412, sectionKey: 'bodywork', role: 'CHECKLIST', vehicleNumber: 'SBZ1234A', agreementNo: null,
    diagramType: 'CAR', cleanliness: null, remarks: '',
    gps: { status: 'OK', lat: 1.35, lng: 103.82, accuracyM: 10 }, inspectorName: 'Field Ong',
    capturedAt: '2026-11-04T09:00:00.000Z', lockedAt: '2026-11-04T09:20:00.000Z',
    odometerKm: 30120, energy: 'FUEL', fuelEighths: 8, batteryPct: null,
    chassisNo: null, jobId: null, visitSeq: null, baselineConditionId: null, createdAt: null, updatedAt: null,
  },
  marks: [
    { id: 'm1', view: 'LEFT', x: 0.4, y: 0.6, zone: 'Front door (L)', damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'NEW', baselineMarkId: null, createdAt: null },
  ],
  photos: [
    { id: 'p1', markId: 'm1', kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/a.jpg', originalHref: null, takenAt: null, gpsLat: null, gpsLng: null },
    { id: 'p2', markId: null, kind: 'WALKAROUND', angle: 'front', url: '/uploads/vehicle-condition/b.jpg', originalHref: null, takenAt: null, gpsLat: null, gpsLng: null },
  ],
  readings: { odometerKm: 30120, energy: 'FUEL', fuelEighths: 8, batteryPct: null },
  baseline: null,
  compare: { newMarks: { minor: 1, major: 0 }, preExisting: 0, resolved: 0, carriedOver: 0, kmDriven: null, odometerWentBackwards: false, fuelShortfallEighths: null, evDropPct: null },
  voucher: null,
};

const ITEM_PHOTO = {
  id: 'p9', markId: null, kind: 'OTHER', angle: 'ITEM-2', url: '/uploads/vehicle-condition/item2.jpg', originalHref: null, takenAt: null, gpsLat: null, gpsLng: null,
};

const tyres = (wheel: string, name: string, dot: string | null, tread: string | null, sidewall: string | null) => [
  field(`dot${wheel}`, `${name} DOT (WWYY)`, dot),
  field(`tread${wheel}`, `${name} tread mm`, tread),
  field(`sidewall${wheel}`, `${name} sidewall`, sidewall),
];

const VIEW: PreopenCheckDetail = {
  id: CHECK_ID,
  ref: 'POC-2026-00012',
  voucherId: 412,
  conditionId: CONDITION_ID,
  vehicleNumber: 'SBZ1234A',
  status: 'IN_PREP',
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
    {
      id: 'a1', checkId: CHECK_ID, source: 'DERIVED', category: 'TYRES', label: 'Front right tyre · replace soon', fieldRef: 'tyre:FR:REPLACE_SOON',
      markIds: [], status: 'OPEN', assigneeNote: null, doneNote: null, waiveReason: null, doneBy: null, doneByName: null, doneAt: null,
      verifiedBy: null, verifiedByName: null, verifiedAt: null, workshopJobId: null, sort: 1, createdBy: null, createdAt: null, updatedAt: null,
    },
  ],
  events: [],
  formSections: [
    { key: 'bodywork', title: 'Bodywork & exterior', fields: [field('vehicleNumber', 'Vehicle Number', 'SBZ1234A'), field('touchUp', 'Bodywork touch-up needed', 'YES'), field('panelAlignment', 'Panel alignment issue', 'NO')] },
    { key: 'interior', title: 'Interior & cabin', fields: [field('seats', 'Seats', 'NEEDS_CLEANING'), field('upholstery', 'Upholstery', 'OK'), field('carpet', 'Carpet', null)] },
    {
      key: 'tyres', title: 'Tyres', fields: [
        ...tyres('FL', 'Front left', '1224', '6.5', 'OK'),
        ...tyres('FR', 'Front right', '0321', '2.4', 'OK'),
        ...tyres('RL', 'Rear left', '1224', '6.1', 'DAMAGED'),
        ...tyres('RR', 'Rear right', '1224', '6.0', 'OK'),
        ...tyres('SP', 'Spare', null, null, null),
      ],
    },
    { key: 'kit', title: 'Breakdown & emergency kit', fields: [field('jack', 'Jack', 'MISSING'), field('warningTriangle', 'Warning triangle', 'PRESENT')] },
    { key: 'electrical', title: 'Operational & electrical', fields: [field('headlamps', 'Headlamps', 'OK'), field('warningLights', 'Dashboard warning lights', 'ON', 'ABS lamp')] },
    { key: 'action-items', title: 'Action items', fields: [field('item1', 'Extra item 1', null), field('item2', 'Extra item 2', 'Replace the boot mat')] },
  ],
  stage1: STAGE1,
  itemPhotos: [ITEM_PHOTO],
  qcSignState: { ok: false, reason: 'Not ready for QC' },
};

type Reply = { status?: number; body: unknown };
const fetchMock = vi.fn();
/** The composed work column also asks for the caller (/api/auth/me) and workshop vendors. */
const sideReply = (url: string): Reply | null => {
  if (url.startsWith('/api/auth/me')) return { body: { success: true, data: { id: 7 } } };
  if (url.startsWith('/api/vendors')) return { body: { success: true, data: [] } };
  return null;
};
const viewReply = (url: string): Reply => sideReply(url) ?? { body: { success: true, data: VIEW } };
let reply: (url: string) => Reply = viewReply;

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (qc: QueryClient, node: React.ReactNode) => <QueryClientProvider client={qc}>{node}</QueryClientProvider>;

beforeEach(() => {
  perms.vehicleChecks = true;
  nav.push.mockReset();
  reply = viewReply;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    const r = reply(url);
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body };
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const openDrawer = async (id: string = CHECK_ID, qc = client()) => {
  const onClose = vi.fn();
  const utils = render(wrap(qc, <PreopenDrawer id={id} onClose={onClose} />));
  const dialog = await screen.findByRole('dialog');
  return { dialog, onClose, qc, utils };
};

const renderEvidence = (view: PreopenCheckDetail = VIEW) => render(wrap(client(), <Stage1Evidence view={view} />));

describe('PreopenDrawer', () => {
  it('is a right drawer labelled by the plate heading, with the ref and the status badge in the band', async () => {
    const { dialog } = await openDrawer();
    expect(await within(dialog).findByRole('heading', { name: 'SBZ1234A' })).toBeTruthy();
    expect(dialog.getAttribute('aria-labelledby')).toBe(PREOPEN_TITLE_ID);
    expect(within(dialog).getByText(/POC-2026-00012/)).toBeTruthy();
    expect(within(dialog).getByText('In prep')).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/pre-open/${CHECK_ID}`);
  });

  it('lays evidence left and the work column right in a 5/7 grid', async () => {
    const { dialog } = await openDrawer();
    const body = await within(dialog).findByTestId('preopen-body');
    expect(body.className).toContain('lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]');
    expect(within(body).getByRole('region', { name: 'Stage 1 answers' })).toBeTruthy();
  });

  it('keeps the ref in the band on one line (never split at its hyphens)', async () => {
    const { dialog } = await openDrawer();
    await within(dialog).findByRole('heading', { name: 'SBZ1234A' });
    const ref = within(dialog).getByText('POC-2026-00012');
    expect(ref.tagName).toBe('SPAN');
    expect(ref.className).toMatch(/whitespace-nowrap/);
  });

  it('tightens the body padding on phones', async () => {
    const { dialog } = await openDrawer();
    const body = await within(dialog).findByTestId('preopen-body');
    expect(body.className.split(/\s+/)).toEqual(expect.arrayContaining(['p-4', 'sm:p-6']));
    expect(body.className.split(/\s+/)).not.toContain('p-6');
  });

  it('puts the work before the evidence in reading order; at lg the evidence moves to the left column', async () => {
    const { dialog } = await openDrawer();
    const body = await within(dialog).findByTestId('preopen-body');
    const [first, second] = Array.from(body.children);
    expect(first.getAttribute('data-testid')).toBe('preopen-work');
    expect(second.getAttribute('data-testid')).toBe('preopen-evidence');
    expect(second.className).toMatch(/lg:order-first/);
  });

  it('ignores a cached view for another check (stale guard)', async () => {
    reply = (url) => sideReply(url) ?? { body: { success: true, data: { ...VIEW, id: OTHER_ID } } };
    const { dialog } = await openDrawer();
    await within(dialog).findByText('Loading…');
    expect(within(dialog).queryByTestId('preopen-body')).toBeNull();
  });

  it('shows the fresh view when a write replaces the cache (remount on rowVersion)', async () => {
    const { dialog, qc } = await openDrawer();
    await within(dialog).findByTestId('preopen-body');
    qc.setQueryData(detailKey(CHECK_ID), { ...VIEW, status: 'READY_FOR_QC', rowVersion: '0x00000000000007D2' });
    expect(await within(dialog).findByText('Ready for QC')).toBeTruthy();
  });

  it('shows an error with retry when the check cannot load', async () => {
    reply = () => ({ status: 500, body: { success: false, error: 'boom' } });
    const { dialog } = await openDrawer();
    expect(await within(dialog).findByRole('button', { name: /try again|retry/i })).toBeTruthy();
  });

  it('closes through the X', async () => {
    const { dialog, onClose } = await openDrawer();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Stage1Evidence', () => {
  it('lists only the answers that need work, with the inline detail', () => {
    renderEvidence();
    const answers = screen.getByRole('region', { name: 'Stage 1 answers' });
    expect(within(answers).getByText('Bodywork touch-up needed')).toBeTruthy();
    expect(within(answers).getByText('Seats')).toBeTruthy();
    expect(within(answers).getByText('Needs cleaning')).toBeTruthy();
    expect(within(answers).getByText('Jack')).toBeTruthy();
    expect(within(answers).getByText('Missing')).toBeTruthy();
    expect(within(answers).getByText('Dashboard warning lights')).toBeTruthy();
    expect(within(answers).getByText(/ABS lamp/)).toBeTruthy();
    expect(within(answers).getByText('Replace the boot mat')).toBeTruthy();
    for (const ok of ['Upholstery', 'Panel alignment issue', 'Headlamps', 'Warning triangle', 'Vehicle Number', 'Carpet', 'Front left sidewall']) {
      expect(within(answers).queryByText(ok)).toBeNull();
    }
  });

  it('says so when every answer was OK', () => {
    const allOk = VIEW.formSections.map((s) => (s.key === 'tyres' ? s : { ...s, fields: s.fields.filter((f) => f.key === 'vehicleNumber') }));
    renderEvidence({ ...VIEW, formSections: allOk });
    expect(within(screen.getByRole('region', { name: 'Stage 1 answers' })).getByText(/Everything was OK/)).toBeTruthy();
  });

  it('shows a full tyre table with the flags raised', () => {
    renderEvidence();
    const table = within(screen.getByRole('region', { name: 'Tyres' })).getByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Wheel', 'DOT', 'Tread', 'Sidewall', 'Flags']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Front left', 'Front right', 'Rear left', 'Rear right', 'Spare']);
    const fr = within(rows[1]).getAllByRole('cell').map((c) => c.textContent);
    expect(fr.slice(0, 4)).toEqual(['Front right', '0321', '2.4 mm', 'OK']);
    expect(within(rows[1]).getByText('Replace soon')).toBeTruthy();
    expect(within(rows[2]).getByText('Damaged')).toBeTruthy();
    expect(within(rows[4]).getAllByRole('cell').slice(1, 4).map((c) => c.textContent)).toEqual(['—', '—', '—']);
  });

  it('scrolls the tyre table sideways on phones, with a visible hint instead of silently slicing columns', () => {
    renderEvidence();
    const card = screen.getByRole('region', { name: 'Tyres' });
    expect(card.className.split(/\s+/)).toEqual(expect.arrayContaining(['p-4', 'sm:p-5']));
    const scroller = within(card).getByRole('region', { name: 'Tyres table' });
    expect(scroller.tabIndex).toBe(0);
    expect(scroller.className).toMatch(/overflow-x-auto/);
    expect(within(scroller).getByRole('table').className).toMatch(/min-w-/);
    const hint = within(card).getByText(/Scroll sideways/);
    expect(hint.className).toMatch(/sm:hidden/);
    const fade = card.querySelector('[data-testid="tyres-fade"]');
    expect(fade?.getAttribute('aria-hidden')).toBe('true');
    expect(fade?.className).toMatch(/from-surface-raised/);
  });

  it('embeds the bodywork check (diagram, marks, walk-around photos) from view.stage1', () => {
    renderEvidence();
    expect(screen.getByRole('region', { name: 'Damage' })).toBeTruthy();
    const damage = screen.getByRole('region', { name: 'Damage' });
    expect(within(damage).getByRole('table')).toBeTruthy();
    expect(within(damage).getAllByText(/Front door \(L\)/).length).toBeGreaterThan(0);
    expect(screen.getByText('Walk-around · front')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says no condition was captured when stage1 is null', () => {
    renderEvidence({ ...VIEW, stage1: null, conditionId: null, itemPhotos: [] });
    expect(screen.getByText('No condition was captured on this check')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Damage' })).toBeNull();
  });

  it('shows the action-item photos once, captioned by item', () => {
    renderEvidence({ ...VIEW, stage1: { ...STAGE1, photos: [...STAGE1.photos, ITEM_PHOTO] } });
    const items = screen.getByRole('region', { name: 'Action-item photos' });
    expect(within(items).getByText('Extra item 2')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Photos' })).queryByText('Extra item 2')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Photos' })).queryByAltText(/item2/)).toBeNull();
  });

  it('offers "Open in Vehicle Checks" only with the vehicle-checks view permission', () => {
    renderEvidence();
    const link = screen.getByRole('link', { name: 'Open in Vehicle Checks' });
    expect(link.getAttribute('href')).toBe(`/vehicle-checks?id=${CONDITION_ID}`);
    cleanup();
    perms.vehicleChecks = false;
    renderEvidence();
    expect(screen.queryByRole('link', { name: 'Open in Vehicle Checks' })).toBeNull();
  });

  it('opening a linked check goes to Vehicle Checks only when allowed', () => {
    const BASE = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const withBaseline = { ...VIEW, stage1: { ...STAGE1, baseline: { id: BASE, role: 'CHECK_IN' as const, lockedAt: null, odometerKm: 30000, energy: 'FUEL' as const, fuelEighths: 6, batteryPct: null, diagramType: 'CAR' as const, marks: [] } } };
    renderEvidence(withBaseline);
    fireEvent.click(screen.getByRole('button', { name: /View baseline/ }));
    expect(nav.push).toHaveBeenCalledWith(`/vehicle-checks?id=${BASE}`);
    cleanup();
    nav.push.mockReset();
    perms.vehicleChecks = false;
    renderEvidence(withBaseline);
    fireEvent.click(screen.getByRole('button', { name: /View baseline/ }));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('has no edit controls (E4)', () => {
    const { container } = renderEvidence();
    const scope = within(container);
    expect(scope.queryAllByRole('textbox')).toEqual([]);
    expect(scope.queryAllByRole('combobox')).toEqual([]);
    expect(scope.queryAllByRole('checkbox')).toEqual([]);
    expect(scope.queryAllByRole('radio')).toEqual([]);
    expect(scope.queryAllByRole('button')).toEqual([]);
    expect(container.querySelectorAll('input, textarea, select, form').length).toBe(0);
  });
});
