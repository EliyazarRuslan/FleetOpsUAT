import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for the endpoints Access Control v2 newly gated:
 * the protected vehicle-state mutations (fleet status/override/return,
 * replacement assign / unassign / register moves), the rental transitions,
 * bookings, the jobs open-rental + self-collect actions, pool categories and
 * the LTA inspection write surface.
 *
 * All of them previously ran on a login cookie alone (or on a hardcoded
 * requireRole array); each now goes through requireModuleView /
 * requireModuleCreate / requireModuleAction, which throw the same
 * AuthError(401)/AuthError(403) — so every case here uses the `role` gate.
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
  // Every Prisma model call resolves null, so a handler that runs past its
  // gate fails on missing data rather than on an undefined property.
  const db = new Proxy(
    {},
    { get: () => new Proxy({}, { get: () => vi.fn(async () => null) }) },
  );
  return {
    AuthError,
    makePool,
    db,
    getUserFromRequest: vi.fn(),
    requireRole: vi.fn(),
    canViewModule: vi.fn(),
    canCreateInModule: vi.fn(),
    canEditField: vi.fn(),
    filterEditableFields: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => m.makePool()),
  getPool: vi.fn(async () => m.makePool()),
  sql: {
    VarChar: Object.assign(() => 'VarChar', {}),
    NVarChar: Object.assign(() => 'NVarChar', {}),
    Decimal: Object.assign(() => 'Decimal', {}),
    Int: 'Int',
    Bit: 'Bit',
    Date: 'Date',
    DateTime2: 'DateTime2',
    UniqueIdentifier: 'UniqueIdentifier',
    MAX: 'MAX',
  },
}));
// Access Control v2 route helpers throw the same AuthError(401/403) that
// requireRole did, so the `role` gate scenarios drive them unchanged.
vi.mock('@/server/accessControl', () => ({
  requireModuleView: (req: unknown) => m.requireRole(req, []),
  requireModuleCreate: (req: unknown) => m.requireRole(req, []),
  requireModuleAction: (req: unknown) => m.requireRole(req, []),
}));
vi.mock('@/server/fieldPermissions', () => ({
  canViewModule: m.canViewModule,
  canCreateInModule: m.canCreateInModule,
  canEditField: m.canEditField,
  filterEditableFields: m.filterEditableFields,
}));
vi.mock('@/server/db', () => ({ db: m.db }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn() }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: vi.fn() }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/closeRental', () => ({ finalizeOpenRentalClose: vi.fn() }));
vi.mock('@/server/replacements/chain', () => ({
  resolveRootVehicle: vi.fn(async (_p: unknown, v: string) => v),
  getActiveCover: vi.fn(),
  releasePreviousCover: vi.fn(),
  releaseOtherCovers: vi.fn(),
  recordAssignment: vi.fn(),
  releaseCoverEvents: vi.fn(),
  resolveRoot: vi.fn(async (_p: unknown, v: string) => ({ kind: 'root', root: v })),
  getOpenCoversOf: vi.fn(async () => []),
  closeCoverEvents: vi.fn(),
  reconcileCoverRow: vi.fn(async () => []),
  releaseCoverForRoot: vi.fn(async () => ({ remainingRoots: [] })),
}));
vi.mock('@/lib/file-storage', () => ({ saveFile: vi.fn(), deleteFile: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({
  putStorageFile: vi.fn(async (args: { subPath: string }) => ({
    subPath: args.subPath,
    storedInSharePoint: false,
    driveItemId: null,
  })),
  mapExtraAppUrl: vi.fn(async () => undefined),
  putUpload: vi.fn(async () => ({
    appUrl: '/uploads/x',
    driveItemId: null,
    webUrl: null,
    storedInSharePoint: false,
  })),
}));
vi.mock('@/lib/realtime', () => ({ pushJobCreated: vi.fn(), pushJobUpdated: vi.fn() }));

import { PATCH as fleetStatusPatch } from '../fleet/[id]/status/route';
import { PATCH as fleetOverridePatch } from '../fleet/[id]/override/route';
import { POST as vehicleReturnPost } from '../fleet/vehicle-return/route';
import { POST as unassignPost } from '../fleet/replacements/unassign/route';
import { POST as releaseRootPost } from '../fleet/replacements/release-root/route';
import { POST as moveToAvailabilityPost } from '../fleet/replacements/move-to-availability/route';
import { POST as assignReplacementPost } from '../vehicle-availability/assign-replacement/route';
import { POST as moveToPoolPost } from '../vehicle-availability/move-to-pool/route';
import { POST as movePost } from '../vehicle-availability/move/route';
import { POST as replacementsPost } from '../replacements/route';
import { PATCH as replacementPatch } from '../replacements/[id]/route';
import { POST as checkInPost } from '../rentals/check-in/route';
import { POST as checkOutPost } from '../rentals/check-out/route';
import { POST as pickupPost } from '../rentals/pickup/route';
import { POST as exchangePost } from '../rentals/exchange/route';
import { POST as bookingsPost } from '../bookings/route';
import { PATCH as bookingPatch } from '../bookings/[id]/route';
import { POST as acceptPost } from '../jobs/[id]/open-rental/accept/route';
import { POST as assignSalesPost } from '../jobs/[id]/open-rental/assign-sales/route';
import { POST as selfCollectReadyPost } from '../jobs/[id]/self-collect/ready/route';
import { POST as selfCollectPickedPost } from '../jobs/[id]/self-collect/picked/route';
import { GET as assigneesGet } from '../jobs/open-rental/assignees/route';
import { POST as poolCategoriesPost, DELETE as poolCategoriesDelete } from '../pool-categories/route';
import { PATCH as ltaPatch } from '../lta-inspections/route';
import { POST as ltaDocPost } from '../lta-inspections/[id]/documents/route';
import { DELETE as ltaDocDelete } from '../lta-inspections/[id]/documents/[docId]/route';
import { POST as testDrivePost } from '../lta-inspections/test-drive/route';

/** Dynamic-route handlers narrow `ctx.params` to their own shape; the harness
 *  hands every case a plain record, so widen at the call site. */
const dyn = (h: unknown) => h as RouteHandler;

const handles = {
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
  canViewModule: m.canViewModule,
  canCreateInModule: m.canCreateInModule,
  canEditField: m.canEditField,
  filterEditableFields: m.filterEditableFields,
};

const cases: RouteCase[] = [
  // Protected dual-master / vehicle state — previously login-only.
  {
    method: 'PATCH', path: '/api/fleet/veh_1/status', handler: dyn(fleetStatusPatch), gate: 'role',
    body: { code: 'AVAILABLE' }, params: { id: 'veh_1' }, correctRole: 'rental_officer',
  },
  {
    method: 'PATCH', path: '/api/fleet/veh_1/override', handler: dyn(fleetOverridePatch), gate: 'role',
    body: { location: 'Depot A' }, params: { id: 'veh_1' }, correctRole: 'rental_officer',
  },
  {
    method: 'POST', path: '/api/fleet/vehicle-return', handler: vehicleReturnPost, gate: 'role',
    body: { vehicleNumber: 'SBA1234X', returnDate: '2026-07-29' }, correctRole: 'customer_service',
  },
  // Replacement assign / unassign / register moves.
  {
    method: 'POST', path: '/api/fleet/replacements/unassign', handler: unassignPost, gate: 'role',
    body: { vehicle: 'SBA1234X' }, correctRole: 'cce',
  },
  {
    method: 'POST', path: '/api/fleet/replacements/release-root', handler: releaseRootPost, gate: 'role',
    body: { vehicle: 'SBA1234X', root: 'SBB5678Y' }, correctRole: 'cce',
  },
  {
    method: 'POST', path: '/api/fleet/replacements/move-to-availability', handler: moveToAvailabilityPost,
    gate: 'role', body: { id: 'pool_1' }, correctRole: 'cce',
  },
  {
    method: 'POST', path: '/api/vehicle-availability/assign-replacement', handler: assignReplacementPost,
    gate: 'role', body: { id: 1, replacementFor: 'SBA1234X' }, correctRole: 'traffic_controller',
  },
  {
    method: 'POST', path: '/api/vehicle-availability/move-to-pool', handler: moveToPoolPost, gate: 'role',
    body: { id: 1 }, correctRole: 'traffic_controller',
  },
  {
    method: 'POST', path: '/api/vehicle-availability/move', handler: movePost, gate: 'role',
    body: { id: 1, targetTab: 'AVAILABLE' }, correctRole: 'rental_officer',
  },
  {
    method: 'POST', path: '/api/replacements', handler: replacementsPost, gate: 'role',
    body: { sourceVehicleNumber: 'SBA1234X', replacementVehicleNumber: 'SBB5678Y' }, correctRole: 'cce',
  },
  {
    method: 'PATCH', path: '/api/replacements/asg_1', handler: dyn(replacementPatch), gate: 'role',
    body: { status: 'ACTIVE' }, params: { id: 'asg_1' }, correctRole: 'cce',
  },
  // Rental transitions.
  {
    method: 'POST', path: '/api/rentals/check-in', handler: checkInPost, gate: 'role',
    body: { vehicleNumber: 'SBA1234X' }, correctRole: 'cce',
  },
  {
    method: 'POST', path: '/api/rentals/check-out', handler: checkOutPost, gate: 'role',
    body: { vehicleNumber: 'SBA1234X' }, correctRole: 'sales_exec',
  },
  {
    method: 'POST', path: '/api/rentals/pickup', handler: pickupPost, gate: 'role',
    body: { vehicleNumber: 'SBA1234X' }, correctRole: 'sales_exec',
  },
  {
    method: 'POST', path: '/api/rentals/exchange', handler: exchangePost, gate: 'role',
    body: { outgoingVehicleNumber: 'SBA1234X', incomingVehicleNumber: 'SBB5678Y' }, correctRole: 'cce',
  },
  // Bookings.
  {
    method: 'POST', path: '/api/bookings', handler: bookingsPost, gate: 'role',
    body: {
      vehicleNumber: 'SBA1234X', customerName: 'ACME', startDate: '2026-08-01', endDate: '2026-08-05',
    },
    correctRole: 'customer_service',
  },
  {
    method: 'PATCH', path: '/api/bookings/bkg_1', handler: dyn(bookingPatch), gate: 'role',
    body: { status: 'CONFIRMED' }, params: { id: 'bkg_1' }, correctRole: 'customer_service',
  },
  // Jobs — open rental + self collect actions.
  {
    method: 'POST', path: '/api/jobs/job_1/open-rental/accept', handler: dyn(acceptPost), gate: 'role',
    params: { id: 'job_1' }, correctRole: 'sales_exec',
  },
  {
    method: 'POST', path: '/api/jobs/job_1/open-rental/assign-sales', handler: dyn(assignSalesPost), gate: 'role',
    body: { salesExecUserId: 2 }, params: { id: 'job_1' }, correctRole: 'cce',
  },
  {
    method: 'POST', path: '/api/jobs/job_1/self-collect/ready', handler: dyn(selfCollectReadyPost), gate: 'role',
    params: { id: 'job_1' }, correctRole: 'cce',
  },
  {
    method: 'POST', path: '/api/jobs/job_1/self-collect/picked', handler: dyn(selfCollectPickedPost), gate: 'role',
    params: { id: 'job_1' }, correctRole: 'cce',
  },
  {
    method: 'GET', path: '/api/jobs/open-rental/assignees', handler: assigneesGet, gate: 'role',
    correctRole: 'cce',
  },
  // Pool categories.
  {
    method: 'POST', path: '/api/pool-categories', handler: poolCategoriesPost, gate: 'role',
    body: { name: 'Standby' }, correctRole: 'rental_officer',
  },
  {
    method: 'DELETE', path: '/api/pool-categories', handler: poolCategoriesDelete, gate: 'role',
    query: { name: 'Standby' }, correctRole: 'rental_officer',
  },
  // LTA inspections write surface.
  {
    method: 'PATCH', path: '/api/lta-inspections', handler: ltaPatch, gate: 'role',
    query: { id: 'lta_1' }, body: { remarks: 'ok' }, correctRole: 'inspector',
  },
  {
    method: 'POST', path: '/api/lta-inspections/lta_1/documents', handler: dyn(ltaDocPost), gate: 'role',
    params: { id: 'lta_1' }, correctRole: 'inspector',
  },
  {
    method: 'DELETE', path: '/api/lta-inspections/lta_1/documents/doc_1', handler: dyn(ltaDocDelete), gate: 'role',
    params: { id: 'lta_1', docId: 'doc_1' }, correctRole: 'inspector',
  },
  {
    method: 'POST', path: '/api/lta-inspections/test-drive', handler: testDrivePost, gate: 'role',
    body: { vehicleNumber: 'SBA1234X', driverName: 'Sam', date: '2026-07-29', outcome: 'PASS' },
    correctRole: 'workshop_staff',
  },
];

runAuthContract('authz contract — vehicle ops, rentals, bookings, LTA', handles, cases);
