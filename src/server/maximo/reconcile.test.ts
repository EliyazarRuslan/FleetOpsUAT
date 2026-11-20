import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  mode: vi.fn(), getReadPool: vi.fn(), getPool: vi.fn(), hasSchema: vi.fn(),
  loadState: vi.fn(), writeState: vi.fn(), emails: vi.fn(), status: vi.fn(), sendMail: vi.fn(),
  query: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool, getPool: m.getPool, sql: { Int: 'int' },
}));
vi.mock('./config', () => ({ maximoSyncMode: m.mode, maximoAlertEmails: m.emails }));
vi.mock('./schema', () => ({ hasMaximoSyncSchema: m.hasSchema }));
vi.mock('./syncState', () => ({
  SYNC_SOURCE: { sync: 'maximo-wo-sync', status: 'maximo-wo-status', reconcile: 'maximo-reconcile' },
  loadMaximoSyncState: m.loadState, writeMaximoSyncState: m.writeState,
}));
vi.mock('@/lib/mailer', () => ({ getMailerStatus: m.status, sendMail: m.sendMail }));

import {
  collectFindings, findingsDigest, runMaximoReconcile, type Finding,
} from './reconcile';

const f = (code: Finding['code'], job: string | null, plate: string | null = 'SGX1A'): Finding =>
  ({ code, workshopJobId: job, plate, detail: `d-${code}` });

let sqls: { text: string; inputs: Record<string, unknown> }[];
let results: (text: string) => Record<string, unknown>[];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  sqls = [];
  results = () => [];
  m.mode.mockReturnValue('live');
  m.hasSchema.mockResolvedValue(true);
  m.emails.mockReturnValue(['ops@example.com']);
  m.status.mockReturnValue({ enabled: true });
  m.sendMail.mockResolvedValue({ messageId: 'x' });
  m.writeState.mockResolvedValue(undefined);
  m.loadState.mockResolvedValue(null);
  m.getReadPool.mockResolvedValue({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input: (name: string, _t: unknown, v: unknown) => { inputs[name] = v; return req; },
        query: async (text: string) => { sqls.push({ text, inputs }); return { recordset: results(text) }; },
      };
      return req;
    },
  });
});

const freshState = [
  { source: 'maximo-wo-sync', last_status: 'OK', stale: 0 },
  { source: 'maximo-wo-status', last_status: 'OK', stale: 0 },
];

describe('findingsDigest', () => {
  it('is empty for none and order independent', () => {
    expect(findingsDigest([])).toBe('');
    const a = [f('HELD', 'A'), f('FAILED', 'B')];
    expect(findingsDigest(a)).toBe(findingsDigest([...a].reverse()));
    expect(findingsDigest(a)).toMatch(/^[0-9a-f]{32}$/);
    expect(findingsDigest(a)).not.toBe(findingsDigest([f('HELD', 'A')]));
  });
});

describe('collectFindings', () => {
  it('NOT_IN_MAXIMO excludes mock links and binds 24', async () => {
    await collectFindings();
    const q = sqls.find((s) => s.text.includes('mx_seen_at IS NULL'))!;
    expect(q.text).toContain("origin <> 'MOCK'");
    expect(q.text).toContain('mw.origin IS NULL OR');
    expect(Object.values(q.inputs)).toContain(24);
    expect(q.text).toContain('COLLATE DATABASE_DEFAULT');
  });
  it('maps rows, state staleness, and skips READER_STALE in mock mode', async () => {
    results = (t) => {
      if (t.includes('fc_sync_state')) {
        return [
          { source: 'maximo-wo-sync', last_status: 'OK', stale: 1 },
          { source: 'maximo-wo-status', last_status: 'ERROR', stale: 1 },
        ];
      }
      if (t.includes("sync_status IN ('HELD', 'FAILED')")) {
        return [
          { workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', last_error: null, vehicle_number: null },
          { workshop_job_id: 'J2', sync_status: 'FAILED', hold_code: null, last_error: 'boom', vehicle_number: 'SGX2B' },
        ];
      }
      return [];
    };
    const live = await collectFindings();
    expect(live.map((x) => x.code).sort()).toEqual(['FAILED', 'HELD', 'READER_STALE', 'SYNC_STALE']);
    expect(live.find((x) => x.code === 'SYNC_STALE')).toMatchObject({ workshopJobId: null, plate: null });
    expect(live.find((x) => x.code === 'FAILED')).toMatchObject({ workshopJobId: 'J2', plate: 'SGX2B' });
    m.mode.mockReturnValue('mock');
    const mock = await collectFindings();
    expect(mock.map((x) => x.code)).not.toContain('READER_STALE');
  });
  it('missing state rows count as stale', async () => {
    const codes = (await collectFindings()).map((x) => x.code);
    expect(codes).toEqual(expect.arrayContaining(['SYNC_STALE', 'READER_STALE']));
  });
});

describe('runMaximoReconcile', () => {
  it('off: no pool, state or mail call', async () => {
    m.mode.mockReturnValue('off');
    expect(await runMaximoReconcile()).toEqual({ skipped: 'off', findings: 0, emailed: false });
    for (const x of [m.getReadPool, m.getPool, m.hasSchema, m.loadState, m.writeState, m.sendMail]) expect(x).not.toHaveBeenCalled();
  });
  it('no schema: skipped, no mail', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await runMaximoReconcile()).toEqual({ skipped: 'no-schema', findings: 0, emailed: false });
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it('first clean run sends nothing', async () => {
    results = (t) => (t.includes('fc_sync_state') ? freshState : []);
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 0, emailed: false });
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.writeState).toHaveBeenCalledWith('maximo-reconcile', expect.objectContaining({ status: 'OK', count: 0, marker: '' }));
  });
  it('same digest as stored: no mail', async () => {
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [{ workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', vehicle_number: 'P' }] : []);
    const digest = findingsDigest([f('HELD', 'J1')]);
    m.loadState.mockResolvedValue({ lastStatus: 'OK', lastSyncedAt: new Date(), lastMarker: digest });
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 1, emailed: false });
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it('changed digest: one email listing each finding once, digest stored', async () => {
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [
        { workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', vehicle_number: 'PLATE-ONE' },
        { workshop_job_id: 'J2', sync_status: 'FAILED', last_error: 'boom', vehicle_number: 'PLATE-TWO' },
      ] : []);
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 2, emailed: true });
    expect(m.sendMail).toHaveBeenCalledTimes(1);
    const { subject, text } = m.sendMail.mock.calls[0][0];
    expect(subject.startsWith('[FleetOps] Maximo sync:')).toBe(true);
    expect(text.split('PLATE-ONE').length - 1).toBe(1);
    expect(text.split('PLATE-TWO').length - 1).toBe(1);
    expect(text).not.toContain('PLATE_MISSING');
    expect(m.writeState).toHaveBeenCalledWith('maximo-reconcile',
      expect.objectContaining({ marker: findingsDigest([f('HELD', 'J1'), f('FAILED', 'J2')]), count: 2 }));
  });
  it('findings gone: one all-clear and digest cleared', async () => {
    results = (t) => (t.includes('fc_sync_state') ? freshState : []);
    m.loadState.mockResolvedValue({ lastStatus: 'OK', lastSyncedAt: new Date(), lastMarker: 'abc' });
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 0, emailed: true });
    expect(m.sendMail).toHaveBeenCalledTimes(1);
    expect(m.sendMail.mock.calls[0][0].text.toLowerCase()).toContain('all clear');
    expect(m.writeState).toHaveBeenCalledWith('maximo-reconcile', expect.objectContaining({ marker: '' }));
  });
  it('no recipients: logs one [maximo] line, stores the digest', async () => {
    m.emails.mockReturnValue([]);
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [{ workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', vehicle_number: 'P' }] : []);
    const r = await runMaximoReconcile();
    expect(r).toEqual({ skipped: null, findings: 1, emailed: false });
    expect(m.sendMail).not.toHaveBeenCalled();
    const logs = (console.log as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) => String(c[0]).startsWith('[maximo]'));
    expect(logs).toHaveLength(1);
    expect(m.writeState).toHaveBeenCalledWith('maximo-reconcile', expect.objectContaining({ marker: findingsDigest([f('HELD', 'J1')]) }));
  });
  it('mailer not ready: digest not stored, retried next hour', async () => {
    m.status.mockReturnValue({ enabled: false });
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [{ workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', vehicle_number: 'P' }] : []);
    m.loadState.mockResolvedValue({ lastStatus: 'OK', lastSyncedAt: new Date(), lastMarker: 'old' });
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 1, emailed: false });
    expect(m.writeState).toHaveBeenCalledWith('maximo-reconcile', expect.objectContaining({ marker: 'old' }));
  });
  it('send rejects: not stored, never throws', async () => {
    m.sendMail.mockRejectedValue(new Error('smtp'));
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [{ workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', vehicle_number: 'P' }] : []);
    m.loadState.mockResolvedValue({ lastStatus: 'OK', lastSyncedAt: new Date(), lastMarker: 'old' });
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 1, emailed: false });
    expect(m.writeState).toHaveBeenCalledWith('maximo-reconcile', expect.objectContaining({ marker: 'old' }));
  });
  it('pool getter rejecting: ERROR state keeps the stored marker, no mail', async () => {
    m.getReadPool.mockRejectedValue(new Error('db down'));
    const r = await runMaximoReconcile();
    expect(r).toEqual({ skipped: null, findings: 0, emailed: false });
    const state = m.writeState.mock.calls[0][1];
    expect(state.status).toBe('ERROR');
    expect(state.marker).toBeUndefined();
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it('schema probe rejecting: marker left alone, no mail', async () => {
    m.hasSchema.mockRejectedValue(new Error('probe'));
    await runMaximoReconcile();
    expect(m.writeState.mock.calls[0][1].status).toBe('ERROR');
    expect(m.writeState.mock.calls[0][1].marker).toBeUndefined();
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it('state read rejecting: no mail, marker left alone', async () => {
    m.loadState.mockRejectedValue(new Error('read failed'));
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [{ workshop_job_id: 'J1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', vehicle_number: 'P' }] : []);
    expect(await runMaximoReconcile()).toEqual({ skipped: null, findings: 0, emailed: false });
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.writeState.mock.calls[0][1].status).toBe('ERROR');
    expect(m.writeState.mock.calls[0][1].marker).toBeUndefined();
  });
  it('cuts long outside text in an e-mail line', async () => {
    results = (t) => (t.includes('fc_sync_state') ? freshState
      : t.includes("sync_status IN ('HELD', 'FAILED')") ? [{ workshop_job_id: 'J2', sync_status: 'FAILED', last_error: 'e'.repeat(500), vehicle_number: 'P' }] : []);
    await runMaximoReconcile();
    const body = m.sendMail.mock.calls[0][0].text as string;
    expect(body).toContain(`${'e'.repeat(300)}…`);
    expect(body).not.toContain('e'.repeat(301));
  });
});
