import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for the Detailing (Command Center) API surface.
 * These routes gate on module/field permissions (canViewModule /
 * canCreateInModule / canEditField / filterEditableFields) after an
 * authentication check — the `permission` gate in {@link runAuthContract}.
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
    // One mock stands in for all three accessControl gates: they share the
    // resolve/AuthError contract the harness's `role` gate drives.
    requireModule: vi.fn(),
    canViewModule: vi.fn(),
    canCreateInModule: vi.fn(),
    canEditField: vi.fn(),
    filterEditableFields: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  AuthError: m.AuthError,
}));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: m.requireModule,
  requireModuleCreate: m.requireModule,
  requireModuleAction: m.requireModule,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => m.makePool()),
  getPool: vi.fn(async () => m.makePool()),
  sql: {
    VarChar: Object.assign(() => 'VarChar', {}),
    NVarChar: Object.assign(() => 'NVarChar', {}),
    Int: 'Int',
    Date: 'Date',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/fieldPermissions', () => ({
  canViewModule: m.canViewModule,
  canCreateInModule: m.canCreateInModule,
  canEditField: m.canEditField,
  filterEditableFields: m.filterEditableFields,
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(), logActionAudit: vi.fn() }));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: vi.fn(async () => {}) }));
vi.mock('@/server/events', () => ({
  pushDetailingAdded: vi.fn(),
  pushBreakdownNew: vi.fn(),
  pushRunnerUpdate: vi.fn(),
}));
vi.mock('@/server/detailingPhotos', () => ({
  parsePhotoUrls: vi.fn(() => []),
  mergeDetailingJobPhotoUrls: vi.fn(async () => true),
}));
vi.mock('@/lib/file-storage', () => ({ saveFile: vi.fn(async () => undefined) }));
vi.mock('@/server/sharepoint/store', () => ({
  putStorageFile: vi.fn(async (args: { subPath: string }) => ({
    subPath: args.subPath,
    storedInSharePoint: false,
    driveItemId: null,
  })),
  mapExtraAppUrl: vi.fn(async () => undefined),
}));
vi.mock('@/server/geocode', () => ({ recordGeocodedPing: vi.fn() }));
vi.mock('@/server/detailing/carryForward', () => ({ recordJobMove: vi.fn() }));

import { GET as detailingGet, PATCH as detailingPatch, POST as detailingPost } from '../detailing/route';
import { GET as actionsGet, POST as actionsPost } from '../detailing/actions/route';
import { GET as historyGet } from '../detailing/history/route';
import { GET as suggestGet } from '../detailing/vehicle-suggest/route';
import { GET as slotsGet, PATCH as slotsPatch } from '../detailing/slots/route';
import { GET as calendarGet } from '../detailing/calendar/route';
import {
  GET as attachmentsGet,
  POST as attachmentsPost,
} from '../detailing/[id]/attachments/route';

const handles = {
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireModule,
  AuthError: m.AuthError,
  canViewModule: m.canViewModule,
  canCreateInModule: m.canCreateInModule,
  canEditField: m.canEditField,
  filterEditableFields: m.filterEditableFields,
};

const cases: RouteCase[] = [
  { method: 'GET', path: '/api/detailing', handler: detailingGet, gate: 'permission' },
  { method: 'PATCH', path: '/api/detailing', handler: detailingPatch, gate: 'permission', body: { id: 'JOB1', status: 'foo' } },
  { method: 'POST', path: '/api/detailing', handler: detailingPost, gate: 'permission', body: {} },
  { method: 'GET', path: '/api/detailing/actions', handler: actionsGet, gate: 'permission', query: { id: 'JOB1' } },
  { method: 'POST', path: '/api/detailing/actions', handler: actionsPost, gate: 'role', body: { jobId: 'JOB1', action: 'MARKED_FAILED', reason: 'contract test' } },
  { method: 'GET', path: '/api/detailing/history', handler: historyGet, gate: 'permission', query: { id: 'JOB1' } },
  { method: 'GET', path: '/api/detailing/vehicle-suggest', handler: suggestGet, gate: 'permission', query: { q: 'sba' } },
  { method: 'GET', path: '/api/detailing/slots', handler: slotsGet, gate: 'permission' },
  { method: 'PATCH', path: '/api/detailing/slots', handler: slotsPatch, gate: 'role', body: { slot: '0930', capacity: 9 } },
  { method: 'GET', path: '/api/detailing/calendar', handler: calendarGet, gate: 'role', query: { month: '2026-07' } },
  // Multipart routes carry no JSON body — the gate fires before the form is
  // read, so the authorized caller falls through to the job-not-found 404.
  { method: 'GET', path: '/api/detailing/[id]/attachments', handler: attachmentsGet as unknown as RouteHandler, gate: 'role', params: { id: 'JOB1' } },
  { method: 'POST', path: '/api/detailing/[id]/attachments', handler: attachmentsPost as unknown as RouteHandler, gate: 'role', params: { id: 'JOB1' } },
];

runAuthContract('authz contract — detailing', handles, cases);
