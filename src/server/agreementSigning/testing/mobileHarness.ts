/**
 * Test-only doubles for the phone's agreement-signing routes. Route tests mock
 * the module boundaries with these and drive `m` per case:
 *
 *   vi.mock('@/lib/mobile-auth', () => mobileModule('auth'));
 */
import { vi } from 'vitest';
import { NextRequest } from 'next/server';

export const ME = { id: 'm1', email: 'ccr@example.com', fullName: 'CCR One', role: 'ccr' };
export const SHA = 'a'.repeat(64);
export const PNG = Buffer.from('png-bytes');

export const m = {
  getPool: vi.fn(async () => pool),
  getReadPool: vi.fn(async () => pool),
  user: vi.fn(),
  ready: vi.fn(),
  access: vi.fn(),
  scopes: null as string | null,
  job: { username: 'Tan Ah Kow', user_email: 'Hirer@Example.com', vehicle_number: 'SLX1234A' } as Record<string, unknown>,
  getById: vi.fn(),
  getActiveForJob: vi.fn(),
  recordSign: vi.fn(),
  recordUnable: vi.fn(),
  finishStamp: vi.fn(),
  signatureBytes: vi.fn(),
  getPageImage: vi.fn(),
  getSigningPages: vi.fn(),
  loadAgreements: vi.fn(),
  uploadBytes: vi.fn(),
  rate: vi.fn(),
  mailerEnabled: true,
  sendSigningCopy: vi.fn(),
  logAudit: vi.fn(),
};

const pool = {
  request: () => {
    const r = {
      input: () => r,
      query: async (text: string) => ({
        recordset: text.includes('workshop_scopes') ? [{ workshop_scopes: m.scopes }] : [m.job],
      }),
    };
    return r;
  },
};

const modules = {
  auth: { getMobileUserFromRequest: (...a: unknown[]) => m.user(...a) },
  db: { getPool: m.getPool, getReadPool: m.getReadPool, sql: { NVarChar: () => 'NVarChar' } },
  schema: { agreementSigningReady: (...a: unknown[]) => m.ready(...a) },
  jobAssignment: { callerJobAccess: (...a: unknown[]) => m.access(...a) },
  store: {
    getById: (...a: unknown[]) => m.getById(...a),
    getActiveForJob: (...a: unknown[]) => m.getActiveForJob(...a),
    recordSign: (...a: unknown[]) => m.recordSign(...a),
    recordUnable: (...a: unknown[]) => m.recordUnable(...a),
  },
  finishStamp: { finishStamp: (...a: unknown[]) => m.finishStamp(...a) },
  signatureFile: {
    signatureUrlFor: (owner: string, id: string) => `/uploads/breakdown-photos/unlinked/${owner}/${id}.png`,
    storedSignatureBytes: (...a: unknown[]) => m.signatureBytes(...a),
  },
  pageImages: {
    getPageImage: (...a: unknown[]) => m.getPageImage(...a),
    getSigningPages: (...a: unknown[]) => m.getSigningPages(...a),
  },
  prefillQueries: { loadAgreements: (...a: unknown[]) => m.loadAgreements(...a) },
  uploadBytes: { loadUploadBytes: (...a: unknown[]) => m.uploadBytes(...a) },
  rateLimit: { checkRateLimit: (...a: unknown[]) => m.rate(...a) },
  mailer: {
    getMailerStatus: () => ({ enabled: m.mailerEnabled }),
    MAX_ATTACHMENT_BYTES: 10 * 1024 * 1024,
    MailAttachmentTooLarge: class extends Error {},
  },
  sendCopy: { sendSigningCopy: (...a: unknown[]) => m.sendSigningCopy(...a) },
  audit: { logAudit: (...a: unknown[]) => m.logAudit(...a) },
};

export function mobileModule(name: keyof typeof modules) {
  return modules[name];
}

/** An open Open Rental pair held by the caller unless overridden. */
export function myPair(o: object = {}) {
  m.scopes = JSON.stringify([{ scope: 'Open Rental', workshop: 'Customer', ccrEmail: ME.email, ...o }]);
}

export function resetMobileHarness() {
  vi.clearAllMocks();
  vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
  m.user.mockResolvedValue(ME);
  m.ready.mockResolvedValue(true);
  m.access.mockResolvedValue('OK');
  m.mailerEnabled = true;
  m.rate.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.loadAgreements.mockResolvedValue(new Map([['SLX1234A', { agreementNo: 'A1', customerEmail: 'billing@example.com' }]]));
  m.getSigningPages.mockResolvedValue([{ width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 }]);
  m.finishStamp.mockResolvedValue({ ok: true });
  m.logAudit.mockResolvedValue(undefined);
  myPair();
}

const BASE = 'http://localhost/api/mobile/assignments/JOB-1/agreement-signing';
export const ctx = (id = 'JOB-1') => ({ params: Promise.resolve({ id }) });
export const pageCtx = (page: string) => ({ params: Promise.resolve({ id: 'JOB-1', page }) });
export const getReq = (path = '') => new NextRequest(`${BASE}${path}`);
export const postReq = (path: string, body: unknown) =>
  new NextRequest(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

/** Waits for work scheduled after the response (runAfter falls back to a detached promise in tests). */
export const flushAfter = () => new Promise(resolve => setTimeout(resolve, 0));
