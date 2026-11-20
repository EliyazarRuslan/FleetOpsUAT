// Maximo work-order sync — off-switch and schema-absent contract (spec 2026-11-20 §5.1, §5.2).
//
// Only the edges are mocked (databases, mailer, auth, the schema probe). Every Maximo module runs
// for real, so this proves the real wiring: with MAXIMO_SYNC_MODE unset nothing opens a pool,
// sends mail or checks a role; in mock mode with the tables absent the runners and routes stop at
// the probe and the write pool is never touched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  getReadPool: vi.fn(),
  getMaxPool: vi.fn(),
  sendMail: vi.fn(),
  requireRole: vi.fn(),
  probe: vi.fn(async () => false),
}));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getReadPool,
  sql: {
    NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int', BigInt: 'BigInt', Bit: 'Bit',
    DateTime2: 'DateTime2', Decimal: () => 'Decimal', MAX: 'MAX',
  },
}));
vi.mock('@/lib/maxdb', () => ({ getMaxPool: m.getMaxPool }));
vi.mock('@/lib/mailer', () => ({
  sendMail: m.sendMail,
  getMailerStatus: () => ({ enabled: true }),
}));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  requireRole: m.requireRole,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}) }));
vi.mock('@/server/maximo/schema', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/maximo/schema')>()),
  hasMaximoSyncSchema: m.probe,
}));

import { GET as settingsGet } from '../settings/maximo-sync/route';
import { POST as retryPost } from '../settings/maximo-sync/retry/route';
import { runMaximoReconcile } from '@/server/maximo/reconcile';
import { runMaximoStatusPoll } from '@/server/maximo/statusPoll';
import { runMaximoSync } from '@/server/maximo/runSync';

const ACTOR = { userId: 'u-1', role: 'super_admin', name: 'Owner' };

function getRequest(): NextRequest {
  return new NextRequest('http://localhost/api/settings/maximo-sync', { method: 'GET' });
}

function retryRequest(): NextRequest {
  return new NextRequest('http://localhost/api/settings/maximo-sync/retry', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost' },
    body: JSON.stringify({ workshopJobId: 'job-1' }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.probe.mockResolvedValue(false);
  m.requireRole.mockResolvedValue(ACTOR);
  vi.stubEnv('MAXIMO_SYNC_MODE', '');
  vi.stubEnv('MAXIMO_SYNC_START_AT', '');
});
afterEach(() => vi.unstubAllEnvs());

function expectNoEdgeCalls(): void {
  expect(m.getPool).not.toHaveBeenCalled();
  expect(m.getReadPool).not.toHaveBeenCalled();
  expect(m.getMaxPool).not.toHaveBeenCalled();
  expect(m.sendMail).not.toHaveBeenCalled();
  expect(m.requireRole).not.toHaveBeenCalled();
  expect(m.probe).not.toHaveBeenCalled();
}

describe('MAXIMO_SYNC_MODE unset (off)', () => {
  it('the three scheduled jobs return on their first line', async () => {
    expect(await runMaximoSync()).toMatchObject({ skipped: 'off', marked: 0, synced: 0, held: 0, retried: 0, failed: 0 });
    expect(await runMaximoStatusPoll()).toMatchObject({ skipped: 'off', read: 0, changed: 0 });
    expect(await runMaximoReconcile()).toMatchObject({ skipped: 'off', findings: 0, emailed: false });
    expectNoEdgeCalls();
  });

  it('GET /api/settings/maximo-sync is 404 and touches nothing', async () => {
    const res = await settingsGet(getRequest());
    expect(res.status).toBe(404);
    expectNoEdgeCalls();
  });

  it('POST /api/settings/maximo-sync/retry is 404 and touches nothing', async () => {
    const res = await retryPost(retryRequest());
    expect(res.status).toBe(404);
    expectNoEdgeCalls();
  });

  it('an unrecognised mode value counts as off', async () => {
    vi.stubEnv('MAXIMO_SYNC_MODE', 'yes');
    expect(await runMaximoSync()).toMatchObject({ skipped: 'off' });
    expect((await settingsGet(getRequest())).status).toBe(404);
    expectNoEdgeCalls();
  });
});

describe('mode mock with the tables absent', () => {
  beforeEach(() => {
    vi.stubEnv('MAXIMO_SYNC_MODE', 'mock');
    m.getReadPool.mockResolvedValue({});
  });

  it('the three scheduled jobs report no-schema and never use the write pool', async () => {
    expect(await runMaximoSync()).toMatchObject({ skipped: 'no-schema', marked: 0, synced: 0 });
    expect(await runMaximoStatusPoll()).toMatchObject({ skipped: 'no-schema', read: 0, changed: 0 });
    expect(await runMaximoReconcile()).toMatchObject({ skipped: 'no-schema', findings: 0, emailed: false });
    expect(m.probe).toHaveBeenCalledTimes(3);
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.getMaxPool).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('both routes are 404 for a super_admin and never use the write pool', async () => {
    expect((await settingsGet(getRequest())).status).toBe(404);
    expect((await retryPost(retryRequest())).status).toBe(404);
    expect(m.requireRole).toHaveBeenCalledTimes(2);
    expect(m.probe).toHaveBeenCalledTimes(2);
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.getMaxPool).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
  });
});
