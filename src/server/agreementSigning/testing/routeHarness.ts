/**
 * Test-only doubles for the dashboard agreement-signing routes. Each route
 * test mocks the same modules with these, so the doubles live in one place:
 *
 *   vi.mock('@/lib/auth', () => harnessModule('auth'));
 */
import { afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SigningError } from '../types';
import type { SigningRow } from '../types';

export class AuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const USER = { userId: 7, email: 'cce@example.com', role: 'cce', roles: ['cce'], branchId: null };
export const JOB_ID = 'JOB-1';

export const h = {
  getPool: vi.fn(async () => h.pool),
  getReadPool: vi.fn(async () => h.pool),
  requireModuleAction: vi.fn(),
  requireModuleView: vi.fn(),
  ready: vi.fn(),
  pool: { request: vi.fn() },
  getActiveForJob: vi.fn(),
  getHistoryForJob: vi.fn(),
  confirmPlacement: vi.fn(),
  cancelPlacing: vi.fn(),
  voidSigning: vi.fn(),
  replaceSigning: vi.fn(),
  finishStamp: vi.fn(),
  getPageImage: vi.fn(),
  getSigningPages: vi.fn(),
};

const modules = {
  auth: { AuthError },
  access: {
    requireModuleAction: (...a: unknown[]) => h.requireModuleAction(...a),
    requireModuleView: (...a: unknown[]) => h.requireModuleView(...a),
  },
  db: { getPool: h.getPool, getReadPool: h.getReadPool, sql: { NVarChar: () => 'NVarChar' } },
  schema: { agreementSigningReady: (...a: unknown[]) => h.ready(...a) },
  store: {
    getActiveForJob: (...a: unknown[]) => h.getActiveForJob(...a),
    getHistoryForJob: (...a: unknown[]) => h.getHistoryForJob(...a),
    confirmPlacement: (...a: unknown[]) => h.confirmPlacement(...a),
    cancelPlacing: (...a: unknown[]) => h.cancelPlacing(...a),
    voidSigning: (...a: unknown[]) => h.voidSigning(...a),
    replaceSigning: (...a: unknown[]) => h.replaceSigning(...a),
  },
  finishStamp: { finishStamp: (...a: unknown[]) => h.finishStamp(...a) },
  pageImages: {
    getPageImage: (...a: unknown[]) => h.getPageImage(...a),
    getSigningPages: (...a: unknown[]) => h.getSigningPages(...a),
  },
};

export function harnessModule(name: keyof typeof modules) {
  return modules[name];
}

export function signingRow(overrides: Partial<SigningRow> = {}): SigningRow {
  const at = new Date('2026-12-17T01:00:00Z');
  return {
    id: 'sig1', jobId: JOB_ID, originalPhotoId: 'photo1', originalUrl: '/api/uploads/photo1',
    originalSha256: 'a'.repeat(64), originalFilename: 'agreement.pdf', pageCount: 2, signPage: null,
    boxX: null, boxY: null, boxW: null, boxH: null, status: 'placing', stampStatus: null,
    signerName: null, signerDesignation: null, signerNricLast4: null, signerNoNric: false, signerIdNote: null,
    signatureUrl: null, signatureSha256: null, witnessMobileUserId: null, witnessName: null,
    signedAtDevice: null, receivedAt: null, signedPhotoId: null, signedUrl: null, signedSha256: null,
    unableReason: null, unableNote: null, voidedBy: null, voidedAt: null, voidReason: null,
    replacedById: null, clientSignId: null, customerEmail: null, sentTo: null, sentAt: null,
    createdBy: '7', createdAt: at, updatedAt: at, ...overrides,
  };
}

afterEach(() => vi.unstubAllEnvs());

export function resetHarness(): void {
  vi.clearAllMocks();
  vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
  h.requireModuleAction.mockResolvedValue(USER);
  h.requireModuleView.mockResolvedValue(USER);
  h.ready.mockResolvedValue(true);
  h.getActiveForJob.mockResolvedValue(signingRow());
  h.getHistoryForJob.mockResolvedValue([]);
}

export const params = <P extends object = object>(extra: P = {} as P) =>
  ({ params: Promise.resolve({ id: JOB_ID, ...extra } as { id: string } & P) });

export function jsonRequest(body: unknown, method = 'POST'): NextRequest {
  return new NextRequest('http://localhost/api/detailing/JOB-1/agreement-signing', {
    method, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

export const getRequest = (query = '') => new NextRequest(`http://localhost/api/detailing/JOB-1/agreement-signing${query}`);

export const conflict = (code: ConstructorParameters<typeof SigningError>[0] = 'AGREEMENT_SIGN_BAD_STATE') =>
  new SigningError(code);
