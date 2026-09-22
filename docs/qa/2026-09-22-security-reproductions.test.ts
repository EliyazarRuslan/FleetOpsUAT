/** Security regressions: rejected inputs must never mutate financial state or serve HTML.
 * All authentication, database, storage, and event boundaries are mocked. No live services.
 * HTML below is an inert marker: this test never opens a browser or executes its script.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  pool: vi.fn(), mobileUser: vi.fn(), webUser: vi.fn(), gate: vi.fn(),
  put: vi.fn(), get: vi.fn(), push: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  getPool: m.pool,
  sql: { VarChar: () => 'varchar', NVarChar: () => 'nvarchar', Decimal: () => 'decimal', Int: 'int', Bit: 'bit' },
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/auth', async (original) => ({ ...await original<object>(), getUserFromRequest: m.webUser }));
vi.mock('@/server/mobile/financialAccess', () => ({ requireMobileFinancialAction: m.gate }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.gate }));
vi.mock('@/server/events', () => ({ pushRunnerUpdate: m.push }));
vi.mock('@/lib/photoStore', () => ({
  getPhotoStore: () => ({ put: m.put, get: m.get, type: () => 'LOCAL' }),
  PHOTO_KINDS: ['EXPENSE_VEH', 'EXPENSE_RPL', 'CHECKLIST_FRONT', 'CHECKLIST_BACK'],
  ALLOWED_MIMES: new Set(['image/jpeg', 'image/png']),
  MAX_PHOTO_BYTES: 5 * 1024 * 1024,
}));

import { AuthError } from '@/lib/auth';
import { POST as paid } from '@/app/api/mobile/customer-charges/[id]/paid/route';
import { POST as voidVoucher } from '@/app/api/mobile/vouchers/[id]/void/route';
import { POST as waive } from '@/app/api/mobile/customer-charges/[id]/waive/route';
import { POST as submitClaim } from '@/app/api/runner/[token]/submit-claim/route';
import { POST as upload } from '@/app/api/runner/[token]/upload/route';
import { GET as servePhoto } from '@/app/api/runner/submission-photos/[id]/route';

function pool(query: (text: string, inputs: Record<string, unknown>) => unknown) {
  return { request() {
    const inputs: Record<string, unknown> = {};
    return {
      input(name: string, _type: unknown, value: unknown) { inputs[name] = value; return this; },
      query(text: string) { return Promise.resolve(query(text, inputs)); },
    };
  } };
}

beforeEach(() => { vi.resetAllMocks(); });

describe('FleetOps security regressions', () => {
  it.each([
    ['waive', waive, { reason: 'Audit regression' }],
    ['paid', paid, {}],
    ['void', voidVoucher, { reason: 'Audit regression' }],
  ])('denies mobile %s when the financial policy denies it', async (_action, handler, body) => {
    m.mobileUser.mockResolvedValue({ id: 'driver-A', role: 'FIELD_OFFICER', active: true });
    m.gate.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    m.pool.mockResolvedValue(pool(() => ({ recordset: [{ id: 'other', type: 'RECOVERY', status: 'SENT' }] })));
    const response = await handler(new NextRequest('http://localhost/api/mobile/test', {
      method: 'POST', body: JSON.stringify(body),
    }), { params: Promise.resolve({ id: 'other' }) });
    expect(response.status).toBe(403);
    expect(m.gate).toHaveBeenCalled();
  });

  it('rejects unsigned caller-chosen paths and MIME metadata before inserting a claim', async () => {
    m.webUser.mockResolvedValue(null);
    const response = await submitClaim(new NextRequest('http://localhost/api/runner/token/submit-claim', {
      method: 'POST', headers: { cookie: 'rt_token=token' },
      body: JSON.stringify({ vehExpenseDeclared: false, rplExpenseDeclared: false, photos: [{ kind: 'EXPENSE_VEH', storageType: 'LOCAL', storagePath: '../private-file', mimeType: 'text/html' }] }),
    }), { params: Promise.resolve({ token: 'token' }) });
    expect(response.status).toBe(400);
    expect(m.pool).not.toHaveBeenCalled();
  });

  it('rejects HTML labelled JPEG and refuses to serve a legacy HTML attachment', async () => {
    const token = 'audit-runner-token';
    const html = '<!doctype html><script>/* audit marker only */</script>';
    let bytes = Buffer.alloc(0);
    let storedPhoto: Record<string, unknown> | null = null;
    m.webUser.mockResolvedValue(null);
    m.pool.mockResolvedValue(pool((text, inputs) => {
      if (text.includes('FROM fc_runner_tokens')) return { recordset: [{ token, job_id: 'job-A', expires_at: null, revoked_at: null }] };
      if (text.includes('SELECT TOP 1 vehicle_number')) return { recordset: [] };
      if (text.includes('SELECT TOP 1 id FROM fc_runner_submissions')) return { recordset: [] };
      if (text.includes('FROM fc_runner_rates')) return { recordset: [] };
      if (text.includes('INSERT INTO fc_runner_submissions (')) return { recordset: [{ id: 100 }] };
      if (text.includes('INSERT INTO fc_runner_submission_photos')) {
        storedPhoto = { storage_type: inputs.storage_type, storage_path: inputs.storage_path, mime_type: inputs.mime };
        return { recordset: [] };
      }
      if (text.includes('FROM fc_runner_submission_photos')) return { recordset: storedPhoto ? [storedPhoto] : [] };
      return { recordset: [], rowsAffected: [1] };
    }));
    m.put.mockImplementation(async (_job, _token, _kind, buffer, mime) => {
      bytes = buffer;
      return { storagePath: 'runner/job-A/photo.jpg', storageType: 'LOCAL', sizeBytes: bytes.length, mimeType: mime };
    });
    m.get.mockImplementation(async () => bytes);
    const form = new FormData();
    form.append('kind', 'EXPENSE_VEH');
    form.append('file', new File([html], 'photo.jpg', { type: 'image/jpeg' }));
    const uploaded = await upload(new NextRequest(`http://localhost/api/runner/${token}/upload`, {
      method: 'POST', headers: { cookie: `rt_${token}=${token}` }, body: form,
    }), { params: Promise.resolve({ token }) });
    expect(uploaded.status).toBe(400);
    expect(m.put).not.toHaveBeenCalled();
    storedPhoto = { storage_type: 'LOCAL', storage_path: 'runner/job-A/photo.jpg', mime_type: 'text/html' };
    bytes = Buffer.from(html);

    m.webUser.mockResolvedValue({ userId: 1, role: 'super_admin' });
    const served = await servePhoto(new NextRequest('http://localhost/api/runner/submission-photos/1'), {
      params: Promise.resolve({ id: '1' }),
    });
    expect(served.status).toBe(415);
    expect(served.headers.get('content-type')).not.toBe('text/html');
  });
});
