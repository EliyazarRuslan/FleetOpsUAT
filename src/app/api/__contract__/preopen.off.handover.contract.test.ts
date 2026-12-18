// Pre-open QC — flag-off and schema-absent contract for the existing routes the
// feature hooks into (plan Task 5.1, HARD RULE 4): the web and mobile rental
// check-out, exchange, check-in and pickup, Command Center Add job, Delivered
// and voucher generate.
//
// The real pre-open guard, consume, lapse and create modules run over a
// recording pool; only non-pre-open side effects are mocked. For each route:
// - the status and body equal the pre-change fixture (the shape the route
//   returned before the pre-open branch);
// - no SQL mentions fc_preopen (schema absent: only the schema probe does);
// - a body carrying preOpenOverride / preOpenJobId is treated exactly like one
//   without them (same response, same SQL, same side effects).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  const state = {
    sqls: [] as string[],
    preopenReady: 0,
    writeQueue: [] as unknown[][],
    job: null as Record<string, unknown> | null,
    eventSeq: 40,
  };
  const respond = (q: string, write: boolean): unknown[] => {
    if (q.includes("OBJECT_ID('fc_preopen_check_counters')")) return [{ ready: state.preopenReady }];
    if (q.includes('SELECT workshop_scopes, vehicle_number') && q.includes('FROM fc_detailing_jobs WHERE id = @id')) return state.job ? [state.job] : [];
    return write ? (state.writeQueue.shift() ?? []) : [];
  };
  const makePool = (write: boolean) => ({
    request: () => {
      const r = {
        input: () => r,
        query: async (q: string) => {
          state.sqls.push(q);
          return { recordset: respond(q, write), rowsAffected: [1] };
        },
      };
      return r;
    },
  });
  return {
    state,
    sqlType: (name: string) => Object.assign(() => name, { toString: () => name }),
    readPool: makePool(false),
    writePool: makePool(true),
    getReadPool: vi.fn(),
    getPool: vi.fn(),
    user: vi.fn(),
    mobileUser: vi.fn(),
    allow: vi.fn(),
    findUnique: vi.fn(),
    recordRentalEvent: vi.fn(),
    changeVehicleStatus: vi.fn(),
    finalizeClose: vi.fn(),
    voucher: vi.fn(),
    finalize: vi.fn(),
    render: vi.fn(),
  };
});

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: {
    NVarChar: m.sqlType('NVarChar'), VarChar: m.sqlType('VarChar'), Int: 'Int', BigInt: 'BigInt', Bit: 'Bit',
    Date: 'Date', DateTime2: 'DateTime2', Decimal: m.sqlType('Decimal'), UniqueIdentifier: 'UniqueIdentifier', MAX: 'MAX',
  },
}));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: m.user,
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/mobile/resolveWebUserId', () => ({ resolveWebUserId: vi.fn(async () => 9) }));
vi.mock('@/server/accessControl', () => ({
  requireModuleAction: m.allow, requireModuleView: m.allow, requirePrincipalAction: m.allow, canViewModuleFor: m.allow,
}));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: vi.fn(), canEditField: vi.fn(), canViewModule: vi.fn(async () => true), canCreateInModule: vi.fn(async () => true),
}));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}), logPatchAudit: vi.fn(async () => {}) }));
vi.mock('@/server/closeRental', () => ({ finalizeOpenRentalClose: m.finalizeClose }));
vi.mock('node:crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:crypto')>()),
  randomBytes: () => Buffer.from([0xab, 0xcd, 0xef]),
}));
// Command Center Add job's own collaborators.
vi.mock('@/server/detailing/laneRankColumn', () => ({ ensureLaneRankColumn: vi.fn(async () => true), laneRankColumnKnown: () => true }));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: vi.fn(async () => {}) }));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: vi.fn() }));
vi.mock('@/server/vendorPortal/release', () => ({ releaseToVendor: vi.fn() }));
vi.mock('@/server/events', () => ({ pushDetailingAdded: vi.fn(), pushBreakdownNew: vi.fn(), pushRunnerUpdate: vi.fn() }));
vi.mock('@/server/detailingPhotos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/detailingPhotos')>()),
  mergeDetailingJobPhotoUrls: vi.fn(async () => {}),
  getDetailingJobPhotoUrls: vi.fn(async () => []),
}));
// Voucher generate's collaborators (the pre-open create hook stays real).
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.voucher,
  finalizeVoucher: m.finalize,
  setInterimPdf: vi.fn(async () => null),
  findTemplate: () => ({ id: 'pre-open-check', title: 'T', sections: [{ key: 's', signatures: [] }], footnotes: [] }),
}));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({ renderVoucherPdf: m.render }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: vi.fn(async () => {}) }));
vi.mock('@/server/sharepoint/store', () => ({
  putUpload: vi.fn(async () => ({ appUrl: '/uploads/voucher-forms/7/v.pdf' })),
  readUploadByAppUrl: vi.fn(async () => null),
}));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: vi.fn(async () => ({})) }));

import { todaySg } from '@/lib/sgTime';
import { resetPreopenQcSchemaCache } from '@/server/preopen/schema';
import { POST as detailingPost } from '../detailing/route';
import { POST as delivered } from '../mobile/assignments/[id]/delivered/route';
import { POST as mobileCheckIn } from '../mobile/rentals/check-in/route';
import { POST as mobileCheckOut } from '../mobile/rentals/check-out/route';
import { POST as mobileExchange } from '../mobile/rentals/exchange/route';
import { POST as mobilePickup } from '../mobile/rentals/pickup/route';
import { POST as generate } from '../mobile/voucher-forms/[id]/generate/route';
import { POST as webCheckIn } from '../rentals/check-in/route';
import { POST as webCheckOut } from '../rentals/check-out/route';
import { POST as webExchange } from '../rentals/exchange/route';
import { POST as webPickup } from '../rentals/pickup/route';

type Body = Record<string, unknown>;

interface HandoverCase {
  name: string;
  call: (body: Body) => Promise<Response>;
  body: Body;
  /** Status and body the route answered before the pre-open branch. */
  fixture: { status: number; body: unknown };
  /** The route itself never opens a pool, so flag off must open none. */
  poolFree: boolean;
  /** The route's own schema is strict, so there are no pre-open keys to carry. */
  strictBody?: boolean;
  setup?: () => void;
}

const PREOPEN_KEYS: Body = { preOpenOverride: { reason: 'Customer cannot wait, QC tomorrow' }, preOpenJobId: 'job-7' };
const EXCHANGE_REF = `EXC-${todaySg().replace(/-/g, '')}-ABCDEF`;
const PLATE = 'SBA1234X';
const JOB_ID = 'job-7';
const EVENT = { success: true, data: { eventId: 41 } };
const EXCHANGE = { success: true, data: { exchangeRef: EXCHANGE_REF } };
const SWAP = { outgoingVehicle: 'SBB2B', incomingVehicle: PLATE };
const CCR = { id: 'mu-1', email: 'ccr@gb.com', fullName: 'Ali Bin Abu' };
const VOUCHER = { id: 7, status: 'DRAFT', voucherType: 'pre-open-check', jobId: null, vehicleNumber: PLATE, signatures: [], pdfUrl: null };
const SIGNED = { ...VOUCHER, status: 'SIGNED', pdfUrl: '/uploads/voucher-forms/7/v.pdf' };

const jsonPost = (url: string, body: Body): NextRequest =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer t' },
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const openRentalJob = (scope: string) => ({
  workshop_scopes: JSON.stringify([{ scope, workshop: 'Customer', ccr: CCR.fullName, ccrEmail: CCR.email }]),
  vehicle_number: 'SBA 1234X',
});

const CASES: readonly HandoverCase[] = [
  { name: 'web check-out', call: (b) => webCheckOut(jsonPost('/api/rentals/check-out', b)), body: { vehicleNumber: PLATE }, fixture: { status: 201, body: EVENT }, poolFree: true },
  { name: 'web exchange', call: (b) => webExchange(jsonPost('/api/rentals/exchange', b)), body: SWAP, fixture: { status: 201, body: EXCHANGE }, poolFree: true },
  { name: 'web check-in', call: (b) => webCheckIn(jsonPost('/api/rentals/check-in', b)), body: { vehicleNumber: PLATE }, fixture: { status: 201, body: EVENT }, poolFree: true },
  { name: 'web pickup', call: (b) => webPickup(jsonPost('/api/rentals/pickup', b)), body: { vehicleNumber: PLATE }, fixture: { status: 201, body: EVENT }, poolFree: true },
  {
    name: 'mobile check-out', call: (b) => mobileCheckOut(jsonPost('/api/mobile/rentals/check-out', b)),
    body: { vehicleNumber: PLATE, bookingId: JOB_ID }, fixture: { status: 200, body: EVENT }, poolFree: true,
  },
  { name: 'mobile exchange', call: (b) => mobileExchange(jsonPost('/api/mobile/rentals/exchange', b)), body: SWAP, fixture: { status: 201, body: EXCHANGE }, poolFree: true },
  { name: 'mobile check-in', call: (b) => mobileCheckIn(jsonPost('/api/mobile/rentals/check-in', b)), body: { vehicleNumber: PLATE }, fixture: { status: 200, body: EVENT }, poolFree: true },
  { name: 'mobile pickup', call: (b) => mobilePickup(jsonPost('/api/mobile/rentals/pickup', b)), body: { vehicleNumber: PLATE }, fixture: { status: 201, body: EVENT }, poolFree: true },
  {
    name: 'Command Center Add job (Open Rental)', call: (b) => detailingPost(jsonPost('/api/detailing', b)),
    body: { date: '2099-01-01', timeSlot: 'OPEN_RENTAL', vehicleNumber: PLATE },
    fixture: { status: 201, body: { success: true, data: { id: 'ID', movedToWaitlist: false, effectiveSlot: 'OPEN_RENTAL' } } },
    poolFree: false,
    setup: () => { m.state.writeQueue = [[], [{ cnt: 0 }], [{ next_order: 1 }], []]; },
  },
  ...['Open Rental', 'Open-Close Rental'].map((scope): HandoverCase => ({
    name: `Delivered (${scope})`, call: (b) => delivered(jsonPost(`/api/mobile/assignments/${JOB_ID}/delivered`, b), params(JOB_ID)),
    body: {},
    fixture: { status: 200, body: { success: true, data: { delivered: true, visitCompleted: false, visitCollected: scope !== 'Open Rental' } } },
    poolFree: false,
    setup: () => { m.state.job = openRentalJob(scope); },
  })),
  {
    name: 'generate (fresh pre-open voucher)', call: () => generate(jsonPost('/api/mobile/voucher-forms/7/generate', {}), params('7')),
    body: {}, fixture: { status: 200, body: { success: true, data: { pdfUrl: SIGNED.pdfUrl, voucher: SIGNED, final: true } } },
    poolFree: true, strictBody: true,
  },
  {
    name: 'generate (signed replay)', call: () => generate(jsonPost('/api/mobile/voucher-forms/7/generate', {}), params('7')),
    body: {}, fixture: { status: 200, body: { success: true, data: { pdfUrl: SIGNED.pdfUrl, voucher: SIGNED, final: true } } },
    poolFree: true, strictBody: true,
    setup: () => { m.voucher.mockResolvedValue({ form: SIGNED, createdByMobileUser: CCR.id }); },
  },
];

const USER = { userId: 4, email: 'cce@gb.com', fullName: 'Cee Cee', role: 'cce', roles: ['cce'], branchId: null };

function resetState(): void {
  vi.clearAllMocks();
  resetPreopenQcSchemaCache();
  m.state.sqls.length = 0;
  m.state.writeQueue = [];
  m.state.job = null;
  m.state.eventSeq = 40;
  m.getReadPool.mockResolvedValue(m.readPool);
  m.getPool.mockResolvedValue(m.writePool);
  m.user.mockResolvedValue(USER);
  m.mobileUser.mockResolvedValue(CCR);
  m.allow.mockResolvedValue(USER);
  m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber: string } }) => ({ id: `v-${where.vehicleNumber}` }));
  m.recordRentalEvent.mockImplementation(async () => { m.state.eventSeq += 1; return m.state.eventSeq; });
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.finalizeClose.mockResolvedValue(undefined);
  m.voucher.mockResolvedValue({ form: VOUCHER, createdByMobileUser: CCR.id });
  m.finalize.mockResolvedValue(SIGNED);
  m.render.mockResolvedValue(Buffer.from('%PDF'));
}

/** Detailing job ids carry Date.now(); everything else is deterministic. */
function normalized(json: unknown): unknown {
  const body = json as { data?: Record<string, unknown> };
  if (body?.data && typeof body.data.id === 'string' && body.data.id.startsWith('c')) {
    return { ...body, data: { ...body.data, id: 'ID' } };
  }
  return json;
}

interface Outcome {
  status: number;
  body: unknown;
  sqls: string[];
  effects: unknown[];
}

async function run(c: HandoverCase, body: Body): Promise<Outcome> {
  resetState();
  c.setup?.();
  const res = await c.call(body);
  return {
    status: res.status,
    body: normalized(await res.json()),
    sqls: [...m.state.sqls],
    effects: [m.recordRentalEvent.mock.calls, m.changeVehicleStatus.mock.calls, m.finalizeClose.mock.calls, m.finalize.mock.calls],
  };
}

const preopenSql = (sqls: readonly string[]): string[] => sqls.filter((q) => /fc_preopen/i.test(q));
const isProbe = (q: string): boolean => q.includes("OBJECT_ID('fc_preopen_check_counters')");

beforeEach(() => {
  vi.unstubAllEnvs();
  for (const flag of ['PREOPEN_QC_ENABLED', 'DAMAGE_BILLING_ENABLED', 'ACCIDENT_SAS_ENABLED', 'VEHICLE_CONDITION_ENABLED']) {
    vi.stubEnv(flag, '');
  }
  m.state.preopenReady = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('flag off: the touched routes behave as before the pre-open branch', () => {
  it.each(CASES)('$name: pre-change status and body, no fc_preopen SQL', async (c) => {
    const out = await run(c, c.body);
    expect({ status: out.status, body: out.body }).toEqual(c.fixture);
    expect(preopenSql(out.sqls)).toEqual([]);
    if (c.poolFree) {
      expect(m.getReadPool).not.toHaveBeenCalled();
      expect(m.getPool).not.toHaveBeenCalled();
    }
  });

  it.each(CASES.filter((c) => !c.strictBody))('$name: preOpenOverride / preOpenJobId are ignored', async (c) => {
    const without = await run(c, c.body);
    const withKeys = await run(c, { ...c.body, ...PREOPEN_KEYS });
    expect(withKeys).toEqual(without);
  });

  it('a malformed preOpenJobId is ignored too (only parsed with the flag on)', async () => {
    const c = CASES[0];
    const out = await run(c, { ...c.body, preOpenJobId: 'x'.repeat(500), preOpenOverride: 'not an object' });
    expect({ status: out.status, body: out.body }).toEqual(c.fixture);
  });
});

describe('flag on, schema absent: the same as flag off apart from the schema probe', () => {
  beforeEach(() => vi.stubEnv('PREOPEN_QC_ENABLED', 'true'));

  it.each(CASES)('$name: pre-change status and body; the only pre-open SQL is the probe', async (c) => {
    const out = await run(c, c.body);
    expect({ status: out.status, body: out.body }).toEqual(c.fixture);
    // Non-vacuous: the real pre-open hook ran and stopped at the probe.
    expect(preopenSql(out.sqls).length).toBeGreaterThan(0);
    expect(preopenSql(out.sqls).every(isProbe)).toBe(true);
  });

  it.each(CASES.filter((c) => !c.strictBody))('$name: a well-formed override and job id change nothing', async (c) => {
    const without = await run(c, c.body);
    const withKeys = await run(c, { ...c.body, ...PREOPEN_KEYS });
    expect(withKeys).toEqual(without);
  });
});
