// Pre-open QC — flag-off and schema-absent contract (plan Task 5.1, HARD RULE 4).
//
// Every pre-open route answers 404 with the flag off and touches no pool; with
// the flag on but the schema absent it answers 404 after the schema probe and
// nothing else (the settings route and the phone's config still work). A walker
// fails the suite if a pre-open route file or method is missing from the table,
// so an unguarded new route cannot slip in. The non-route surfaces HARD RULE 4
// names are pinned here too. Session lookups are mocked: the wrapper reads the
// session before the flag by design (Task 3.1, damageRoute parity).
//
// The touched existing routes (rental hand-outs and returns, Command Center Add
// job, Delivered, generate) live in preopen.off.handover.contract.test.ts.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  const state = { sqls: [] as string[], preopenReady: 0, rows: [] as Record<string, unknown>[] };
  const pool = {
    request: () => {
      const r = {
        input: () => r,
        query: async (q: string) => {
          state.sqls.push(q);
          if (q.includes("OBJECT_ID('fc_preopen_check_counters')")) return { recordset: [{ ready: state.preopenReady }] };
          if (q.includes("OBJECT_ID('fc_vehicle_conditions')")) return { recordset: [{ ready: 1 }] };
          return { recordset: state.rows, rowsAffected: [0] };
        },
      };
      return r;
    },
  };
  return {
    state,
    pool,
    getReadPool: vi.fn(),
    getPool: vi.fn(),
    user: vi.fn(),
    mobileUser: vi.fn(),
    allow: vi.fn(),
  };
});

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: {
    NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int', BigInt: 'BigInt', Bit: 'Bit',
    DateTime2: 'DateTime2', UniqueIdentifier: 'UniqueIdentifier', MAX: 'MAX',
  },
}));
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    getUserFromRequest: m.user,
    requireRole: async () => {
      const u = await m.user();
      if (!u) throw new actual.AuthError('Not authenticated', 401);
      return u;
    },
  };
});
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/server/accessControl', () => ({
  canViewModuleFor: m.allow, requirePrincipalAction: m.allow, requireModuleAction: m.allow, requireModuleView: m.allow,
}));
vi.mock('@/server/bookingAccess', () => ({ mayBookVehicles: m.allow }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}) }));
vi.mock('@/server/appSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/appSettings')>()),
  getEnumSetting: vi.fn(async () => 'warn'),
  getNumberSetting: vi.fn(async (key: string) => (key.includes('age') ? 6 : 3)),
  setEnumSetting: vi.fn(async () => {}),
  setNumberSetting: vi.fn(async () => {}),
}));

import * as preopenList from '../pre-open/route';
import * as preopenStatus from '../pre-open/status/route';
import * as preopenDetail from '../pre-open/[id]/route';
import * as preopenActions from '../pre-open/[id]/actions/route';
import * as preopenAction from '../pre-open/[id]/actions/[actionId]/route';
import * as preopenPdf from '../pre-open/[id]/pdf/route';
import * as preopenQc from '../pre-open/[id]/qc/route';
import * as preopenVehicleStatus from '../pre-open/[id]/vehicle-status/route';
import * as preopenWorkshop from '../pre-open/[id]/workshop/route';
import * as mobileConfig from '../mobile/pre-open/config/route';
import * as settingsPreopen from '../settings/preopen-qc/route';
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { walkaroundSetEnabled } from '@/lib/preopen/walkaroundFlag';
import { PREOPEN_FAMILY, VOUCHER_FAMILIES } from '@/lib/vehicleVouchers/families';
import { VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import { resetPreopenQcSchemaCache } from '@/server/preopen/schema';
import { baselineFor } from '@/server/vehicleCondition/api';
import { resetVehicleConditionSchemaCache } from '@/server/vehicleCondition/schema';
import { conditionSource } from '@/server/vehicleHistory/sources/condition';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
type Method = (typeof METHODS)[number];
type RouteModule = Record<string, unknown>;
type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** What the route does with the flag on and the schema absent. */
type SchemaAbsent = 'not-found' | 'settings' | 'mobile-config';

interface RouteRow {
  /** Path under src/app/api, as the walker sees it. */
  file: string;
  url: string;
  mod: RouteModule;
  methods: readonly Method[];
  schemaAbsent: SchemaAbsent;
  /** Write body; a strict route needs its own shape to reach the handler. */
  body?: unknown;
}

const ID = '6f1c1d1e-0000-4000-8000-000000000001';
const ACTION_ID = '6f1c1d1e-0000-4000-8000-000000000002';
const PARAMS = { id: ID, actionId: ACTION_ID };

const ROUTES: readonly RouteRow[] = [
  { file: 'pre-open/route.ts', url: '/api/pre-open', mod: preopenList, methods: ['GET', 'POST'], schemaAbsent: 'not-found' },
  { file: 'pre-open/status/route.ts', url: '/api/pre-open/status?plate=SBA1234A', mod: preopenStatus, methods: ['GET'], schemaAbsent: 'not-found' },
  { file: 'pre-open/[id]/route.ts', url: `/api/pre-open/${ID}`, mod: preopenDetail, methods: ['GET'], schemaAbsent: 'not-found' },
  { file: 'pre-open/[id]/actions/route.ts', url: `/api/pre-open/${ID}/actions`, mod: preopenActions, methods: ['POST'], schemaAbsent: 'not-found' },
  {
    file: 'pre-open/[id]/actions/[actionId]/route.ts', url: `/api/pre-open/${ID}/actions/${ACTION_ID}`,
    mod: preopenAction, methods: ['PATCH'], schemaAbsent: 'not-found',
  },
  { file: 'pre-open/[id]/pdf/route.ts', url: `/api/pre-open/${ID}/pdf`, mod: preopenPdf, methods: ['GET'], schemaAbsent: 'not-found' },
  { file: 'pre-open/[id]/qc/route.ts', url: `/api/pre-open/${ID}/qc`, mod: preopenQc, methods: ['POST'], schemaAbsent: 'not-found' },
  {
    file: 'pre-open/[id]/vehicle-status/route.ts', url: `/api/pre-open/${ID}/vehicle-status`,
    mod: preopenVehicleStatus, methods: ['POST'], schemaAbsent: 'not-found',
  },
  { file: 'pre-open/[id]/workshop/route.ts', url: `/api/pre-open/${ID}/workshop`, mod: preopenWorkshop, methods: ['POST'], schemaAbsent: 'not-found' },
  { file: 'mobile/pre-open/config/route.ts', url: '/api/mobile/pre-open/config', mod: mobileConfig, methods: ['GET'], schemaAbsent: 'mobile-config' },
  { file: 'settings/preopen-qc/route.ts', url: '/api/settings/preopen-qc', mod: settingsPreopen, methods: ['GET', 'PATCH'], schemaAbsent: 'settings',
    body: { enforcement: 'block' } },
];

const API_DIR = path.resolve(__dirname, '..');
const WALKED_DIRS = ['pre-open', 'mobile/pre-open'];

function routeFilesUnder(rel: string): string[] {
  const abs = path.join(API_DIR, rel);
  return readdirSync(abs, { withFileTypes: true }).flatMap((entry) => {
    const child = path.posix.join(rel, entry.name);
    if (entry.isDirectory()) return routeFilesUnder(child);
    return entry.name === 'route.ts' ? [child] : [];
  });
}

const exportedMethods = (mod: RouteModule): Method[] =>
  METHODS.filter((method) => typeof mod[method] === 'function');

const WRITE_BODY = { voucherId: 1, op: 'start', outcome: 'PASS', status: 'AVAILABLE', enforcement: 'block' };

function requestFor(method: Method, url: string, body: unknown): NextRequest {
  const write = method !== 'GET' && method !== 'HEAD';
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: {
      origin: 'http://localhost', host: 'localhost', authorization: 'Bearer t',
      ...(write ? { 'content-type': 'application/json' } : {}),
    },
    ...(write ? { body: JSON.stringify(body) } : {}),
  });
}

async function call(row: RouteRow, method: Method): Promise<Response> {
  const handler = row.mod[method] as Handler;
  return handler(requestFor(method, row.url, row.body ?? WRITE_BODY), { params: Promise.resolve(PARAMS) });
}

const cases = ROUTES.flatMap((row) => row.methods.map((method) => ({ row, method, name: `${method} ${row.url}` })));
const preopenSql = (): string[] => m.state.sqls.filter((q) => /fc_preopen/i.test(q));
const onlyTheProbe = (): boolean => m.state.sqls.every((q) => q.includes("OBJECT_ID('fc_preopen_check_counters')"));

const USER = { userId: 1, email: 'admin@gb.com', fullName: 'Admin', role: 'super_admin', roles: ['super_admin'], branchId: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  for (const flag of ['PREOPEN_QC_ENABLED', 'DAMAGE_BILLING_ENABLED', 'ACCIDENT_SAS_ENABLED', 'VEHICLE_CONDITION_ENABLED']) {
    vi.stubEnv(flag, '');
  }
  resetPreopenQcSchemaCache();
  resetVehicleConditionSchemaCache();
  m.state.sqls.length = 0;
  m.state.preopenReady = 0;
  m.state.rows = [];
  m.getReadPool.mockResolvedValue(m.pool);
  m.getPool.mockResolvedValue(m.pool);
  m.user.mockResolvedValue(USER);
  m.mobileUser.mockResolvedValue({ id: 'mu-1', email: 'ccr@gb.com', fullName: 'Ali' });
  m.allow.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('pre-open route table', () => {
  it('lists every route file under pre-open/** and mobile/pre-open/**', () => {
    const walked = WALKED_DIRS.flatMap(routeFilesUnder).sort();
    const listed = ROUTES.map((r) => r.file).filter((f) => WALKED_DIRS.some((d) => f.startsWith(`${d}/`))).sort();
    expect(walked).toEqual(listed);
  });

  it.each(ROUTES.map((r) => [r.file, r] as const))('%s: every exported method is in the table', (_file, row) => {
    expect(exportedMethods(row.mod)).toEqual([...row.methods]);
  });
});

describe('flag off: every pre-open route is a 404 that touches no pool', () => {
  it.each(cases)('$name', async ({ row, method }) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call(row, method);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, error: 'Not found' });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.state.sqls).toEqual([]);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('flag on, schema absent', () => {
  beforeEach(() => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(cases.filter((c) => c.row.schemaAbsent === 'not-found'))('$name → 404 after the schema probe only', async ({ row, method }) => {
    const res = await call(row, method);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, error: 'Not found' });
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.state.sqls.length).toBeGreaterThan(0);
    expect(onlyTheProbe()).toBe(true);
  });

  it.each(cases.filter((c) => c.row.schemaAbsent === 'settings'))('$name still works (settings live in fc_app_settings)', async ({ row, method }) => {
    const res = await call(row, method);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { enforcement: expect.any(String) } });
    expect(preopenSql()).toEqual([]);
  });

  it('GET /api/mobile/pre-open/config answers with schemaReady false, so the phone does not offer the template', async () => {
    const row = ROUTES.find((r) => r.schemaAbsent === 'mobile-config')!;
    const res = await call(row, 'GET');
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ schemaReady: false });
    expect(m.getPool).not.toHaveBeenCalled();
    expect(onlyTheProbe()).toBe(true);
  });
});

describe('flag off: non-route surfaces', () => {
  const OPEN_LEG = { role: 'CHECK_OUT', vehicle: 'PRIMARY' } as const;
  const RENTAL_OPEN = { sectionKey: 'open', category: 'RENTAL' } as const;

  it('baselineFor on a rental open leg returns null with no read', async () => {
    expect(await baselineFor(OPEN_LEG, 7, 'SBA1234A', { callerOnJob: true }, RENTAL_OPEN)).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('baselineFor on a rental close leg reads the condition store only', async () => {
    await baselineFor({ role: 'CHECK_IN', vehicle: 'PRIMARY' }, 7, 'SBA1234A', { callerOnJob: true }, { sectionKey: 'close', category: 'RENTAL' });
    expect(preopenSql()).toEqual([]);
  });

  describe('vehicle history condition source', () => {
    const CAPTURE = {
      id: '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60', voucher_id: 42, voucher_type: 'pre-open-check', section_key: 'bodywork',
      role: 'CHECKLIST', vehicle_number: 'SNB4821K', agreement_no: null, captured_at: new Date('2026-10-20T03:00:00Z'),
      inspector_name: 'Ravi Kumar', locked_at: new Date('2026-10-20T03:10:00Z'), sent_at: null,
      energy: 'FUEL', fuel_eighths: 4, odometer_km: 51412, b_energy: null, b_fuel_eighths: null, b_odometer_km: null,
      new_minor: 0, new_major: 0, pre_existing: 0, resolved: 0,
    };
    const ref = { vehicleNumber: 'SNB 4821K', vehicleId: null };
    const range = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-10-31T00:00:00Z') };

    it('fetch: a pre-open capture keeps the Checklist title; no pre-open probe or read', async () => {
      m.state.rows = [CAPTURE];
      const events = await conditionSource.fetch(ref, range);
      expect(events).toEqual([expect.objectContaining({ id: `condition:${CAPTURE.id}`, title: 'Checklist', type: 'condition' })]);
      expect(events).toHaveLength(1);
      expect(preopenSql()).toEqual([]);
    });

    it('stats: the condition count only; no pre-open probe or read', async () => {
      m.state.rows = [{ total: 3, earliest: new Date('2026-10-02T00:00:00Z') }];
      expect(await conditionSource.stats(ref)).toEqual({ count: 3, earliest: '2026-10-02T00:00:00.000Z' });
      expect(preopenSql()).toEqual([]);
    });
  });

  it.each([['', false], ['true', true]] as const)('walkaroundSetEnabled() equals damageBillingEnabled() (damage billing %j)', (env, on) => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', env);
    expect(walkaroundSetEnabled()).toBe(damageBillingEnabled());
    expect(walkaroundSetEnabled()).toBe(on);
  });

  it('the pre-open form is in neither the picker\'s standing list nor the template registry', () => {
    expect(preopenQcEnabled()).toBe(false);
    expect(VOUCHER_FAMILIES).not.toContain(PREOPEN_FAMILY);
    expect(VOUCHER_FAMILIES.map((f) => f.id)).toEqual(['rental-st', 'rental-lt', 'exchange']);
    expect(VOUCHER_TEMPLATES.some((t) => t.id === 'pre-open-check')).toBe(false);
  });
});
