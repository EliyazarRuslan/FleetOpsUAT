import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for the Operations API surface — call intakes, CCE
 * follow-ups, recoveries (breakdowns + tow), workshop, wash jobs, inspections,
 * traffic and repair-completed, plus the Command Center action endpoints.
 *
 * Every route here gates through `@/server/accessControl`
 * (requireModuleView / requireModuleCreate / requireModuleAction). All three
 * share one contract — resolve the AuthUser or throw AuthError(401|403) — so a
 * single mock backs all of them and the harness drives it as the `role` gate.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  const makePool = () => ({
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: [], rowsAffected: [0] })),
      };
      return c;
    }),
  });
  // Prisma stand-in: every model method resolves empty, so an authorized
  // caller falls through to a 404/400 rather than touching a database.
  const model = new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) => {
      if (prop === 'findMany') return vi.fn(async () => []);
      if (prop === 'count') return vi.fn(async () => 0);
      if (prop === 'createMany') return vi.fn(async () => ({ count: 0 }));
      if (prop === 'findUnique' || prop === 'findFirst') return vi.fn(async () => null);
      return vi.fn(async () => ({ id: 1 }));
    },
  });
  const db = new Proxy({} as Record<string, unknown>, { get: () => model });
  return { AuthError, makePool, db, requireModule: vi.fn() };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: vi.fn(async () => null),
  AuthError: m.AuthError,
}));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: m.requireModule,
  requireModuleCreate: m.requireModule,
  requireModuleAction: m.requireModule,
}));
vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => m.makePool()),
  getReadPool: vi.fn(async () => m.makePool()),
  sql: {
    VarChar: Object.assign(() => 'VarChar', {}),
    NVarChar: Object.assign(() => 'NVarChar', {}),
    Int: 'Int',
    Bit: 'Bit',
    Date: 'Date',
    DateTime2: 'DateTime2',
    Decimal: () => 'Decimal',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/db', () => ({ db: m.db }));
vi.mock('@/server/events', () => ({
  pushBreakdownNew: vi.fn(),
  pushDetailingAdded: vi.fn(),
  pushRunnerUpdate: vi.fn(),
}));
vi.mock('@/server/geocode', () => ({ recordGeocodedPing: vi.fn() }));
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: vi.fn(async () => {}) }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({
  changeVehicleStatus: vi.fn(async () => {}),
}));
vi.mock('@/server/workflow', () => ({
  getInstanceForObject: vi.fn(async () => null),
  approve: vi.fn(async () => ({ success: true })),
  reject: vi.fn(async () => ({ success: true })),
}));
vi.mock('@/server/workshopQuotations', () => ({
  listQuotationsForJob: vi.fn(async () => []),
  createQuotation: vi.fn(async () => ({ id: 1 })),
  getQuotationById: vi.fn(async () => null),
  canDecideQuotation: vi.fn(async () => 'LEGACY'),
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn(), logPatchAudit: vi.fn() }));
vi.mock('@/lib/file-storage', () => ({
  saveUploadedFile: vi.fn(async () => ({ url: '/uploads/x.jpg' })),
  deleteStoredFile: vi.fn(async () => {}),
}));

import { GET as intakesGet, POST as intakesPost } from '../call-intakes/route';
import { GET as intakeGet, PATCH as intakePatch } from '../call-intakes/[id]/route';
import { POST as classifyPost } from '../call-intakes/[id]/classify/route';
import { POST as closePost } from '../call-intakes/[id]/close/route';
import { POST as routeDownstreamPost } from '../call-intakes/[id]/route-to-downstream/route';

import { GET as followupsGet, POST as followupsPost } from '../cce-followups/route';
import { GET as followupGet, PATCH as followupPatch } from '../cce-followups/[id]/route';
import { POST as followupDone } from '../cce-followups/[id]/done/route';
import { POST as followupCancel } from '../cce-followups/[id]/cancel/route';

import { GET as breakdownsGet, POST as breakdownsPost } from '../breakdowns/route';
import { PATCH as breakdownPatch } from '../breakdowns/[id]/route';
import { POST as breakdownDispatch } from '../breakdowns/[id]/dispatch/route';
import { GET as prefillGet, PUT as prefillPut } from '../breakdowns/[id]/prefill/route';
import { GET as towDispatchGet, POST as towDispatchPost } from '../breakdowns/[id]/tow-dispatch/route';
import { GET as towGet, PATCH as towPatch, DELETE as towDelete } from '../tow-dispatches/[id]/route';
import { GET as vendorsGet, POST as vendorsPost } from '../tow-vendors/route';
import { GET as vendorGet, PATCH as vendorPatch, DELETE as vendorDelete } from '../tow-vendors/[id]/route';

import { GET as workshopGet, POST as workshopPost, PATCH as workshopPatch } from '../workshop/route';
import { GET as workshopSummaryGet } from '../workshop/summary/route';
import { POST as customerUpdatePost } from '../workshop/[id]/customer-update/route';
import { GET as jobQuotationsGet, POST as jobQuotationsPost } from '../workshop/[id]/quotations/route';

import { GET as washGet, POST as washPost } from '../wash-jobs/route';

import { GET as inspectionsGet, POST as inspectionsPost } from '../inspections/route';
import { GET as inspectionGet, PUT as inspectionPut } from '../inspections/[id]/route';
import { POST as inspectionSubmit } from '../inspections/[id]/submit/route';
import { POST as inspectionSignature } from '../inspections/[id]/signature/route';
import { GET as damagesGet, POST as damagesPost } from '../inspections/[id]/damages/route';
import { PUT as damagePut, DELETE as damageDelete } from '../inspections/[id]/damages/[damageId]/route';

import { GET as trafficGet } from '../traffic/route';
import { GET as liveMapGet } from '../traffic/live-map/route';
import { GET as fleetLocationsGet } from '../traffic/fleet-locations/route';
import { GET as repairCompletedGet } from '../repair-completed/route';

import { GET as commandCenterGet } from '../command-center/route';
import { POST as detailingDispatch } from '../detailing/[id]/dispatch/route';
import { POST as failedAccident } from '../detailing/failed-accident/route';
import { POST as approveReopen } from '../detailing/completed/[id]/approve-reopen/route';

const handles = { requireRole: m.requireModule, AuthError: m.AuthError };

const id = { id: 'X1' };

const cases: RouteCase[] = [
  // Call intakes — module 'call-intakes'
  { method: 'GET', path: '/api/call-intakes', handler: intakesGet, gate: 'role', correctRole: 'cce' },
  { method: 'POST', path: '/api/call-intakes', handler: intakesPost, gate: 'role', correctRole: 'cce', body: { summary: 'call' } },
  { method: 'GET', path: '/api/call-intakes/X1', handler: intakeGet as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id },
  { method: 'PATCH', path: '/api/call-intakes/X1', handler: intakePatch as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: { summary: 'edit' } },
  { method: 'POST', path: '/api/call-intakes/X1/classify', handler: classifyPost as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: { classification: 'RECOVERY', urgency: 'URGENT' } },
  { method: 'POST', path: '/api/call-intakes/X1/close', handler: closePost as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id },
  { method: 'POST', path: '/api/call-intakes/X1/route-to-downstream', handler: routeDownstreamPost as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: {} },

  // CCE follow-ups — module 'cce-followups'
  { method: 'GET', path: '/api/cce-followups', handler: followupsGet, gate: 'role', correctRole: 'cce' },
  { method: 'POST', path: '/api/cce-followups', handler: followupsPost, gate: 'role', correctRole: 'cce', body: { reason: 'GENERAL', dueAt: '2026-08-01T00:00:00.000Z', customerCode: 'C1' } },
  { method: 'GET', path: '/api/cce-followups/X1', handler: followupGet as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id },
  { method: 'PATCH', path: '/api/cce-followups/X1', handler: followupPatch as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: { notes: 'n' } },
  { method: 'POST', path: '/api/cce-followups/X1/done', handler: followupDone as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id },
  { method: 'POST', path: '/api/cce-followups/X1/cancel', handler: followupCancel as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: { reason: 'no longer needed' } },

  // Recoveries — module 'recoveries'
  { method: 'GET', path: '/api/breakdowns', handler: breakdownsGet, gate: 'role', correctRole: 'recovery_team' },
  { method: 'POST', path: '/api/breakdowns', handler: breakdownsPost, gate: 'role', correctRole: 'recovery_team', body: { vehicleNumber: 'SBA1234X', summary: 'engine' } },
  { method: 'PATCH', path: '/api/breakdowns/X1', handler: breakdownPatch as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id, body: { severity: 'HIGH' } },
  { method: 'POST', path: '/api/breakdowns/X1/dispatch', handler: breakdownDispatch as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id, body: { mobileUserId: 'MU1' } },
  { method: 'GET', path: '/api/breakdowns/X1/prefill', handler: prefillGet as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id },
  { method: 'PUT', path: '/api/breakdowns/X1/prefill', handler: prefillPut as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: { callTakenBy: 'me' } },
  { method: 'GET', path: '/api/breakdowns/X1/tow-dispatch', handler: towDispatchGet as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id },
  { method: 'POST', path: '/api/breakdowns/X1/tow-dispatch', handler: towDispatchPost as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id, body: { vendorId: 'V1' } },
  { method: 'GET', path: '/api/tow-dispatches/X1', handler: towGet as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id },
  { method: 'PATCH', path: '/api/tow-dispatches/X1', handler: towPatch as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id, body: { status: 'ARRIVED' } },
  { method: 'DELETE', path: '/api/tow-dispatches/X1', handler: towDelete as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id },
  { method: 'GET', path: '/api/tow-vendors', handler: vendorsGet, gate: 'role', correctRole: 'recovery_team' },
  { method: 'POST', path: '/api/tow-vendors', handler: vendorsPost, gate: 'role', body: { name: 'Vendor', phone: '123' } },
  { method: 'GET', path: '/api/tow-vendors/X1', handler: vendorGet as unknown as RouteHandler, gate: 'role', correctRole: 'recovery_team', params: id },
  { method: 'PATCH', path: '/api/tow-vendors/X1', handler: vendorPatch as unknown as RouteHandler, gate: 'role', params: id, body: { name: 'Vendor 2' } },
  { method: 'DELETE', path: '/api/tow-vendors/X1', handler: vendorDelete as unknown as RouteHandler, gate: 'role', params: id },

  // Workshop — module 'workshop'
  { method: 'GET', path: '/api/workshop', handler: workshopGet, gate: 'role', correctRole: 'workshop_staff' },
  { method: 'POST', path: '/api/workshop', handler: workshopPost, gate: 'role', correctRole: 'workshop_staff', body: { vehicleNumber: 'SBA1234X', workshopName: 'WS' } },
  { method: 'PATCH', path: '/api/workshop', handler: workshopPatch, gate: 'role', correctRole: 'workshop_staff', query: { id: 'X1' }, body: { status: 'ONGOING' } },
  { method: 'GET', path: '/api/workshop/summary', handler: workshopSummaryGet, gate: 'role', correctRole: 'workshop_staff' },
  { method: 'POST', path: '/api/workshop/X1/customer-update', handler: customerUpdatePost as unknown as RouteHandler, gate: 'role', correctRole: 'workshop_staff', params: id, body: { message: 'ready tomorrow' } },
  { method: 'GET', path: '/api/workshop/X1/quotations', handler: jobQuotationsGet as unknown as RouteHandler, gate: 'role', correctRole: 'workshop_staff', params: id },
  { method: 'POST', path: '/api/workshop/X1/quotations', handler: jobQuotationsPost as unknown as RouteHandler, gate: 'role', correctRole: 'workshop_staff', params: id, body: { items: [] } },

  // Wash jobs — module 'wash-jobs'
  { method: 'GET', path: '/api/wash-jobs', handler: washGet, gate: 'role', correctRole: 'wash_vendor' },
  { method: 'POST', path: '/api/wash-jobs', handler: washPost, gate: 'role', correctRole: 'wash_vendor', body: { vehicleNumber: 'SBA1234X', washVendor: 'V' } },

  // Inspections — module 'inspections'
  { method: 'GET', path: '/api/inspections', handler: inspectionsGet, gate: 'role', correctRole: 'inspector' },
  { method: 'POST', path: '/api/inspections', handler: inspectionsPost, gate: 'role', correctRole: 'inspector', body: {} },
  { method: 'GET', path: '/api/inspections/X1', handler: inspectionGet as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: id },
  { method: 'PUT', path: '/api/inspections/X1', handler: inspectionPut as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: id, body: { mileage: 1000 } },
  { method: 'POST', path: '/api/inspections/X1/submit', handler: inspectionSubmit as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: id, body: {} },
  { method: 'POST', path: '/api/inspections/X1/signature', handler: inspectionSignature as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: id, body: { signatureUrl: '/uploads/s.png' } },
  { method: 'GET', path: '/api/inspections/X1/damages', handler: damagesGet as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: id },
  { method: 'POST', path: '/api/inspections/X1/damages', handler: damagesPost as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: id, body: { area: 'FRONT', description: 'scratch' } },
  { method: 'PUT', path: '/api/inspections/X1/damages/D1', handler: damagePut as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: { id: 'X1', damageId: 'D1' }, body: { description: 'dent' } },
  { method: 'DELETE', path: '/api/inspections/X1/damages/D1', handler: damageDelete as unknown as RouteHandler, gate: 'role', correctRole: 'inspector', params: { id: 'X1', damageId: 'D1' } },

  // Traffic / repair completed
  { method: 'GET', path: '/api/traffic', handler: trafficGet, gate: 'role', correctRole: 'traffic_controller' },
  { method: 'GET', path: '/api/traffic/live-map', handler: liveMapGet, gate: 'role', correctRole: 'traffic_controller' },
  { method: 'GET', path: '/api/traffic/fleet-locations', handler: fleetLocationsGet, gate: 'role', correctRole: 'traffic_controller' },
  { method: 'GET', path: '/api/repair-completed', handler: repairCompletedGet, gate: 'role', correctRole: 'workshop_staff' },

  // Command Center action endpoints — module 'detailing'
  { method: 'GET', path: '/api/command-center', handler: commandCenterGet, gate: 'role', correctRole: 'cce' },
  { method: 'POST', path: '/api/detailing/X1/dispatch', handler: detailingDispatch as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id, body: { mobileUserId: 'MU1' } },
  { method: 'POST', path: '/api/detailing/failed-accident', handler: failedAccident, gate: 'role', correctRole: 'cce', body: { jobId: 'JOB1', reason: 'accident on site' } },
  { method: 'POST', path: '/api/detailing/completed/X1/approve-reopen', handler: approveReopen as unknown as RouteHandler, gate: 'role', correctRole: 'cce', params: id },
];

runAuthContract('authz contract — operations', handles, cases);
