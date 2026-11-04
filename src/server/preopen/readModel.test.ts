import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VehicleCheckDetail } from '@/server/vehicleCondition/staffDetail';
import { getPool, getReadPool } from '@/lib/db';
import { callsMatching, db, onSql, resetDb } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  listEvents: vi.fn(),
  staffDetail: vi.fn(),
}));

vi.mock('@/lib/db', async () => (await import('../damageBilling/__fixtures__/fakeDb')).dbModule);
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('./events', () => ({ listPreopenEvents: m.listEvents }));
vi.mock('@/server/vehicleCondition/staffDetail', () => ({ getVehicleCheckDetail: m.staffDetail }));

import { getCheckDetail } from './detail';
import { PreopenError } from './errors';
import { PREOPEN_PAGE_SIZE, UNLOGGED_LIMIT, listChecks } from './list';
import { parseMarkIds, readActions, readHeader, sameVersion } from './rows';

const CHECK_ID = '6f1c1d1e-0000-4000-8000-000000000001';
const HEADER = /FROM fc_preopen_checks c/;
const ACTIONS = /FROM fc_preopen_actions a/;
const FORM = /SELECT form_data FROM fc_vehicle_voucher_forms/;
const LIST = /COUNT\(\*\) OVER \(\) AS total_count/;
const COUNTS = /AS prep_count/;
const UNLOGGED = /LEFT JOIN fc_preopen_checks c ON c\.voucher_id = v\.id/;

const headerRow = (over: Record<string, unknown> = {}) => ({
  id: CHECK_ID, ref: 'POC-2026-00012', voucher_id: 42, condition_id: 'cond-1', vehicle_number: 'SBZ1234A',
  status: 'IN_PREP', submitted_by: 'mu-7', submitted_by_name: 'Field Ong', submitted_at: new Date('2026-11-04T09:30:00Z'),
  qc_signed_by_user_id: null, qc_signed_by_name: null, qc_signed_at: null, qc_note: null, qc_pdf_url: null,
  suggested_status: null, confirmed_status: null, consumed_by_kind: null, consumed_ref: null, consumed_at: null,
  lapsed_at: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: new Date('2026-11-04T10:00:00Z'),
  row_version: '0x00000000000007D1', ...over,
});

const actionRow = (over: Record<string, unknown> = {}) => ({
  id: 'a-1', check_id: CHECK_ID, source: 'DERIVED', category: 'KIT', label: 'Jack missing', field_ref: 'field:kit.jack',
  mark_ids: '[]', status: 'DONE', assignee_note: null, done_note: 'Replaced', waive_reason: null,
  done_by_user_id: 5, done_by_name: 'Cee Cee', done_at: new Date('2026-11-04T11:00:00Z'),
  verified_by_user_id: null, verified_by_name: null, verified_at: null, workshop_job_id: null, sort: 0,
  created_by_user_id: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: new Date('2026-11-04T11:00:00Z'),
  ...over,
});

const exec = async () => {
  const pool = await getPool();
  return () => pool.request();
};

beforeEach(() => {
  vi.clearAllMocks();
  resetDb();
  m.hasSchema.mockResolvedValue(true);
  m.listEvents.mockResolvedValue([]);
  m.staffDetail.mockResolvedValue(null);
});

describe('rows', () => {
  it('reads the header without a lock hint by default and the row_version as hex', async () => {
    onSql(HEADER, [headerRow()]);
    const header = await readHeader(await exec(), CHECK_ID);
    const call = callsMatching(HEADER)[0];
    expect(call.sql).not.toMatch(/UPDLOCK/);
    expect(call.sql).toMatch(/CONVERT\(VARCHAR\(18\), c\.row_version, 1\) AS row_version/);
    expect(call.inputs.id).toBe(CHECK_ID);
    expect(header).toMatchObject({
      id: CHECK_ID, ref: 'POC-2026-00012', voucherId: 42, conditionId: 'cond-1', vehicleNumber: 'SBZ1234A',
      status: 'IN_PREP', submittedByName: 'Field Ong', submittedAt: '2026-11-04T09:30:00.000Z',
      rowVersion: '0x00000000000007D1', qcPdfUrl: null,
    });
  });

  it('takes UPDLOCK + HOLDLOCK on the check row only when asked', async () => {
    onSql(HEADER, [headerRow()]);
    await readHeader(await exec(), CHECK_ID, true);
    expect(callsMatching(HEADER)[0].sql).toMatch(/FROM fc_preopen_checks c WITH \(UPDLOCK, HOLDLOCK\)/);
  });

  it('returns null for an unknown check', async () => {
    onSql(HEADER, []);
    expect(await readHeader(await exec(), CHECK_ID)).toBeNull();
  });

  it('compares row versions case-insensitively', () => {
    expect(sameVersion('0x00000000000007d1', '0x00000000000007D1')).toBe(true);
    expect(sameVersion('0x00000000000007D1', '0x00000000000007D2')).toBe(false);
  });

  it('reads the actions in sort order with the doer and verifier names', async () => {
    onSql(ACTIONS, [actionRow({ verified_by_user_id: 9, verified_by_name: 'Quinn Lead', verified_at: new Date('2026-11-04T12:00:00Z') })]);
    const actions = await readActions(await exec(), CHECK_ID);
    const call = callsMatching(ACTIONS)[0];
    expect(call.sql).toMatch(/ORDER BY a\.sort, a\.created_at/);
    expect(call.sql).toMatch(/LEFT JOIN users du ON du\.id = a\.done_by_user_id/);
    expect(call.sql).toMatch(/LEFT JOIN users vu ON vu\.id = a\.verified_by_user_id/);
    expect(call.inputs.check_id).toBe(CHECK_ID);
    expect(actions[0]).toMatchObject({
      id: 'a-1', source: 'DERIVED', category: 'KIT', status: 'DONE', doneBy: 5, doneByName: 'Cee Cee',
      verifiedBy: 9, verifiedByName: 'Quinn Lead', verifiedAt: '2026-11-04T12:00:00.000Z', markIds: [],
    });
  });

  it('parses mark ids defensively', () => {
    expect(parseMarkIds('["mk-1","mk-2"]')).toEqual(['mk-1', 'mk-2']);
    expect(parseMarkIds('not json')).toEqual([]);
    expect(parseMarkIds('{"a":1}')).toEqual([]);
    expect(parseMarkIds('["mk-1",7,null]')).toEqual(['mk-1']);
    expect(parseMarkIds(null)).toEqual([]);
  });
});

describe('listChecks', () => {
  const pool = () => getReadPool();

  it('prep tab lists SUBMITTED, IN_PREP and QC_FAILED with paging and badge counts', async () => {
    onSql(LIST, [{
      id: CHECK_ID, ref: 'POC-2026-00012', vehicle_number: 'SBZ1234A', status: 'IN_PREP', submitted_by_name: 'Field Ong',
      submitted_at: new Date('2026-11-04T09:30:00Z'), updated_at: new Date('2026-11-04T10:00:00Z'), qc_signed_at: null,
      action_count: 3, pending_count: 2, workshop_count: 1, total_count: 31,
    }]);
    onSql(COUNTS, [{ prep_count: 31, qc_count: 4 }]);
    const page = await listChecks(await pool(), { tab: 'prep', page: 2 });
    const call = callsMatching(LIST)[0];
    expect(call.sql).toMatch(/c\.status IN \('SUBMITTED', 'IN_PREP', 'QC_FAILED'\)/);
    expect(call.sql).toMatch(/a\.workshop_job_id IS NOT NULL THEN 1 ELSE 0 END\) AS workshop_count/);
    expect(call.inputs).toMatchObject({ offset: PREOPEN_PAGE_SIZE, page_size: PREOPEN_PAGE_SIZE });
    expect(PREOPEN_PAGE_SIZE).toBe(25);
    expect(page).toMatchObject({ total: 31, page: 2, pageSize: 25, counts: { prep: 31, qc: 4 } });
    expect(page.rows[0]).toEqual({
      id: CHECK_ID, ref: 'POC-2026-00012', plate: 'SBZ1234A', status: 'IN_PREP', submittedByName: 'Field Ong',
      submittedAt: '2026-11-04T09:30:00.000Z', updatedAt: '2026-11-04T10:00:00.000Z', qcSignedAt: null,
      actionCount: 3, pendingCount: 2, workshopCount: 1,
    });
  });

  it('qc tab lists READY_FOR_QC only', async () => {
    await listChecks(await pool(), { tab: 'qc', page: 1 });
    expect(callsMatching(LIST)[0].sql).toMatch(/c\.status IN \('READY_FOR_QC'\)/);
  });

  it('all tab filters by the optional status as a bound parameter', async () => {
    await listChecks(await pool(), { tab: 'all', status: 'CONSUMED', page: 1 });
    const filtered = callsMatching(LIST)[0];
    expect(filtered.sql).toMatch(/c\.status = @status/);
    expect(filtered.inputs.status).toBe('CONSUMED');
    resetDb();
    await listChecks(await pool(), { tab: 'all', page: 1 });
    expect(callsMatching(LIST)[0].sql).not.toMatch(/c\.status (=|IN)/);
  });

  it('matches q against the normalised plate or the ref, parameterised and LIKE-escaped', async () => {
    await listChecks(await pool(), { tab: 'all', q: ' sbz 1234-a ', page: 1 });
    const call = callsMatching(LIST)[0];
    expect(call.sql).toMatch(/c\.vehicle_number LIKE @q_plate OR c\.ref LIKE @q_ref/);
    expect(call.inputs).toMatchObject({ q_plate: '%SBZ1234A%', q_ref: '%SBZ 1234-A%' });
    resetDb();
    await listChecks(await pool(), { tab: 'all', q: '50%_off', page: 1 });
    expect(callsMatching(LIST)[0].inputs).toMatchObject({ q_plate: '%50[%][_]OFF%', q_ref: '%50[%][_]OFF%' });
  });

  it('a q that normalises to no plate searches the ref only', async () => {
    await listChecks(await pool(), { tab: 'all', q: ' - ', page: 1 });
    const call = callsMatching(LIST)[0];
    expect(call.sql).toMatch(/c\.ref LIKE @q_ref/);
    expect(call.sql).not.toMatch(/@q_plate/);
  });

  it('a blank q adds no search clause', async () => {
    await listChecks(await pool(), { tab: 'prep', q: '   ', page: 1 });
    expect(callsMatching(LIST)[0].sql).not.toMatch(/LIKE/);
  });

  it('lists up to 20 signed pre-open vouchers that have no check row (the generate safety net)', async () => {
    onSql(UNLOGGED, [{ id: 77, vehicle_number: ' sbz 1234 a ', signed_at: new Date('2026-11-04T08:00:00Z'), created_by_name: 'Field Ong' }]);
    const page = await listChecks(await pool(), { tab: 'prep', page: 1 });
    const call = callsMatching(UNLOGGED)[0];
    expect(call.sql).toMatch(/TOP \(@unlogged_limit\)/);
    expect(call.sql).toMatch(/v\.voucher_type = @voucher_type AND v\.status = 'SIGNED' AND c\.id IS NULL/);
    expect(call.inputs).toMatchObject({ unlogged_limit: UNLOGGED_LIMIT, voucher_type: 'pre-open-check' });
    expect(UNLOGGED_LIMIT).toBe(20);
    expect(page.unlogged).toEqual([{
      voucherId: 77, voucherNo: 'VF-000077', plate: 'SBZ1234A', signedAt: '2026-11-04T08:00:00.000Z', createdByName: 'Field Ong',
    }]);
  });

  it('empty results give zero totals and counts', async () => {
    const page = await listChecks(await pool(), { tab: 'qc', page: 1 });
    expect(page).toEqual({ rows: [], total: 0, page: 1, pageSize: 25, counts: { prep: 0, qc: 0 }, unlogged: [] });
  });

  it('answers NOT_READY without listing when the schema is missing', async () => {
    m.hasSchema.mockResolvedValue(false);
    await expect(listChecks(await pool(), { tab: 'prep', page: 1 })).rejects.toMatchObject({ code: 'NOT_READY' });
    expect(db.calls).toHaveLength(0);
  });
});

describe('getCheckDetail', () => {
  const stage1 = {
    condition: { id: 'cond-1' },
    marks: [],
    photos: [
      { id: 'p1', markId: null, kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/f.jpg', originalHref: null, takenAt: null, gpsLat: null, gpsLng: null },
      { id: 'p2', markId: null, kind: 'OTHER', angle: 'ITEM-2', url: '/uploads/i2.jpg', originalHref: null, takenAt: null, gpsLat: null, gpsLng: null },
      { id: 'p3', markId: null, kind: 'OTHER', angle: 'MISC', url: '/uploads/o.jpg', originalHref: null, takenAt: null, gpsLat: null, gpsLng: null },
    ],
  } as unknown as VehicleCheckDetail;

  beforeEach(() => {
    onSql(HEADER, [headerRow()]);
    onSql(ACTIONS, [actionRow()]);
    onSql(FORM, [{ form_data: JSON.stringify({
      'kit.jack': 'MISSING', 'electrical.warningLights': 'ON', 'electrical.warningLights.detail': 'ABS',
      'tyres.treadFL': 2.5, 'bodywork.touchUp': '  ',
    }) }]);
    m.staffDetail.mockResolvedValue(stage1);
    m.listEvents.mockResolvedValue([{
      id: 1, checkId: CHECK_ID, plate: 'SBZ1234A', kind: 'CREATED', from: null, to: 'POC-2026-00012', note: null,
      actorUserId: null, actorMobileUserId: 'mu-7', actorName: 'Field Ong', at: new Date('2026-11-04T09:31:00Z'),
    }]);
  });

  it('throws NOT_FOUND for an unknown check', async () => {
    onSql(HEADER, []);
    const err = await getCheckDetail(await getPool(), CHECK_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PreopenError);
    expect(err).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('returns the header, actions, events, Stage 1 form, evidence, sign state and suggestion', async () => {
    const detail = await getCheckDetail(await getPool(), CHECK_ID);
    expect(callsMatching(FORM)[0].inputs.id).toBe(42);
    expect(detail).toMatchObject({
      id: CHECK_ID, ref: 'POC-2026-00012', conditionId: 'cond-1', rowVersion: '0x00000000000007D1', pdfReady: false,
      actions: [{ id: 'a-1', doneByName: 'Cee Cee' }],
      qcSignState: { ok: false, reason: 'Not ready for QC' },
      suggestedStatus: 'Pending QC',
      stage1,
    });
    expect(detail).not.toHaveProperty('qcPdfUrl');
    expect(detail).not.toHaveProperty('submittedBy');
    expect(detail.events).toEqual([expect.objectContaining({ kind: 'CREATED', actorName: 'Field Ong' })]);
    expect(detail.events[0]).not.toHaveProperty('actorMobileUserId');
    expect(m.staffDetail).toHaveBeenCalledWith('cond-1');
    expect(detail.itemPhotos.map((p) => p.id)).toEqual(['p2']);
  });

  it('renders the Stage 1 answers through the template: labels and values only', async () => {
    const detail = await getCheckDetail(await getPool(), CHECK_ID);
    const section = (key: string) => detail.formSections.find((s) => s.key === key);
    expect(section('kit')).toMatchObject({ title: 'Breakdown & emergency kit' });
    expect(section('kit')?.fields).toContainEqual({ key: 'jack', label: 'Jack', value: 'MISSING', detail: null });
    expect(section('electrical')?.fields).toContainEqual({ key: 'warningLights', label: 'Dashboard warning lights', value: 'ON', detail: 'ABS' });
    expect(section('tyres')?.fields).toContainEqual({ key: 'treadFL', label: 'Front left tread mm', value: '2.5', detail: null });
    expect(section('bodywork')?.fields).toContainEqual({ key: 'touchUp', label: 'Bodywork touch-up needed', value: null, detail: null });
    expect(detail.formSections.map((s) => s.key)).toEqual(['bodywork', 'interior', 'tyres', 'kit', 'electrical', 'action-items']);
  });

  it('a passed check reports the PDF as ready without exposing its URL', async () => {
    onSql(HEADER, [headerRow({ status: 'QC_PASSED', qc_pdf_url: '/uploads/preopen-qc/x/y.pdf', qc_signed_by_user_id: 9, qc_signed_by_name: 'Quinn Lead' })]);
    const detail = await getCheckDetail(await getPool(), CHECK_ID);
    expect(detail).toMatchObject({ pdfReady: true, qcSignedBy: 9, qcSignedByName: 'Quinn Lead', suggestedStatus: 'Available' });
    expect(JSON.stringify(detail)).not.toContain('/uploads/preopen-qc/');
  });

  it('READY_FOR_QC with every action verified can be signed', async () => {
    onSql(HEADER, [headerRow({ status: 'READY_FOR_QC' })]);
    onSql(ACTIONS, [actionRow({ verified_by_user_id: 9, verified_at: new Date('2026-11-04T12:00:00Z') })]);
    const detail = await getCheckDetail(await getPool(), CHECK_ID);
    expect(detail.qcSignState).toEqual({ ok: true });
  });

  it('a check with no condition has no Stage 1 evidence and does not call the vehicle-checks reader', async () => {
    onSql(HEADER, [headerRow({ condition_id: null })]);
    const detail = await getCheckDetail(await getPool(), CHECK_ID);
    expect(detail).toMatchObject({ conditionId: null, stage1: null, itemPhotos: [] });
    expect(m.staffDetail).not.toHaveBeenCalled();
  });

  it('answers NOT_READY without reading when the schema is missing', async () => {
    m.hasSchema.mockResolvedValue(false);
    await expect(getCheckDetail(await getPool(), CHECK_ID)).rejects.toMatchObject({ code: 'NOT_READY' });
    expect(db.calls).toHaveLength(0);
  });
});
