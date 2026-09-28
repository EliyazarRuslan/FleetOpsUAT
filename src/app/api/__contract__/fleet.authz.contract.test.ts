import { vi } from 'vitest';
import { runAuthContract, type RouteCase } from '@/test/authContract';

/**
 * Authorization contract for the fleet-operations write surface: accidents,
 * vehicle availability, the replacement pool, and standby vehicles. Mixes
 * `role` (requireRole) gates on writes with `permission` gates on reads/PATCH
 * and an authenticated-only standby read.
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
  return {
    AuthError,
    makePool,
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
    Int: 'Int',
    Bit: 'Bit',
    Date: 'Date',
    DateTime2: 'DateTime2',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/fieldPermissions', () => ({
  canViewModule: m.canViewModule,
  canCreateInModule: m.canCreateInModule,
  canEditField: m.canEditField,
  filterEditableFields: m.filterEditableFields,
}));
// Access Control v2 route helpers throw the same AuthError(401/403) that
// requireRole did, so the `role` gate scenarios drive them unchanged.
vi.mock('@/server/accessControl', () => ({
  requireModuleView: (req: unknown) => m.requireRole(req, []),
  requireModuleCreate: (req: unknown) => m.requireRole(req, []),
  requireModuleAction: (req: unknown) => m.requireRole(req, []),
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn() }));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/imports/nameNormalization', () => ({
  loadCceNormalizer: vi.fn(async () => (x: string | null) => x),
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/replacements/chain', () => ({
  resolveRootVehicle: vi.fn(),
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

import { GET as accidentsGet, POST as accidentsPost, PATCH as accidentsPatch } from '../accidents/route';
import { GET as vaGet, POST as vaPost, PATCH as vaPatch } from '../vehicle-availability/route';
import { GET as replGet, POST as replPost, PATCH as replPatch } from '../fleet/replacements/route';
import { GET as standbyGet, POST as standbyPost, PATCH as standbyPatch, DELETE as standbyDelete } from '../standby-vehicles/route';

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
  // accidents
  { method: 'GET', path: '/api/accidents', handler: accidentsGet, gate: 'permission', correctRole: 'cce' },
  { method: 'POST', path: '/api/accidents', handler: accidentsPost, gate: 'role', body: {}, correctRole: 'customer_service' },
  { method: 'PATCH', path: '/api/accidents', handler: accidentsPatch, gate: 'role', body: {}, correctRole: 'customer_service' },
  // vehicle-availability
  { method: 'GET', path: '/api/vehicle-availability', handler: vaGet, gate: 'permission', correctRole: 'customer_service' },
  { method: 'POST', path: '/api/vehicle-availability', handler: vaPost, gate: 'role', body: {}, correctRole: 'rental_officer' },
  { method: 'PATCH', path: '/api/vehicle-availability', handler: vaPatch, gate: 'permission', body: { id: 1, status: 'foo' }, correctRole: 'rental_officer' },
  // fleet/replacements
  { method: 'GET', path: '/api/fleet/replacements', handler: replGet, gate: 'permission', correctRole: 'rental_officer' },
  { method: 'POST', path: '/api/fleet/replacements', handler: replPost, gate: 'role', body: {}, correctRole: 'rental_officer' },
  { method: 'PATCH', path: '/api/fleet/replacements', handler: replPatch, gate: 'permission', body: { id: 1, status: 'foo' }, correctRole: 'rental_officer' },
  // standby-vehicles
  { method: 'GET', path: '/api/standby-vehicles', handler: standbyGet, gate: 'auth' },
  { method: 'POST', path: '/api/standby-vehicles', handler: standbyPost, gate: 'role', body: {}, correctRole: 'traffic_controller' },
  { method: 'PATCH', path: '/api/standby-vehicles', handler: standbyPatch, gate: 'role', body: {}, correctRole: 'traffic_controller' },
  { method: 'DELETE', path: '/api/standby-vehicles', handler: standbyDelete, gate: 'role', correctRole: 'traffic_controller' },
];

runAuthContract('authz contract — fleet ops', handles, cases);
