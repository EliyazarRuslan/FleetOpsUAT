import { vi } from 'vitest';
import { runAuthContract, type RouteCase } from '@/test/authContract';

/**
 * Authorization contract for the Vehicle History read surface.
 *
 * Every route federates across modules a caller may not otherwise be able to
 * see, so the gate matters more here than on a single-table endpoint: the
 * timeline must not become a side channel around the per-module grants. The
 * three read routes go through requireModuleView('vehicle-history'); the
 * workbook download goes through requireModuleAction(…, 'export'). All four
 * throw the same AuthError(401)/AuthError(403), so each case uses the `role`
 * gate.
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
// The v2 route helpers throw the same AuthError(401/403) requireRole did, so
// the `role` gate scenarios drive them unchanged.
vi.mock('@/server/accessControl', () => ({
  requireModuleView: (req: unknown) => m.requireRole(req, []),
  requireModuleCreate: (req: unknown) => m.requireRole(req, []),
  requireModuleAction: (req: unknown) => m.requireRole(req, []),
}));

import { GET as timelineGet } from '../vehicle-history/route';
import { GET as summaryGet } from '../vehicle-history/summary/route';
import { GET as suggestGet } from '../vehicle-history/suggest/route';
import { GET as exportGet } from '../vehicle-history/export/route';

const handles = {
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
};

const cases: RouteCase[] = [
  {
    method: 'GET', path: '/api/vehicle-history', handler: timelineGet, gate: 'role',
    query: { vehicle: 'SGX1234A' }, correctRole: 'cce',
  },
  // The type filter is applied server-side, so it must not open a path that
  // skips the gate.
  {
    method: 'GET', path: '/api/vehicle-history', handler: timelineGet, gate: 'role',
    query: { vehicle: 'SGX1234A', types: 'accident,workshop', since: '2026-01-01' },
    correctRole: 'recovery_team',
  },
  {
    method: 'GET', path: '/api/vehicle-history/summary', handler: summaryGet, gate: 'role',
    query: { vehicle: 'SGX1234A' }, correctRole: 'traffic_controller',
  },
  {
    method: 'GET', path: '/api/vehicle-history/suggest', handler: suggestGet, gate: 'role',
    query: { q: 'SGX' }, correctRole: 'customer_service',
  },
  {
    method: 'GET', path: '/api/vehicle-history/export', handler: exportGet, gate: 'role',
    query: { vehicle: 'SGX1234A' }, correctRole: 'rental_officer',
  },
];

runAuthContract('authz contract — vehicle history', handles, cases);
