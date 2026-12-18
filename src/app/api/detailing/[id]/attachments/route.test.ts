import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    active: vi.fn(), history: vi.fn(), createPlacing: vi.fn(), remove: vi.fn(),
    requireModuleAction: vi.fn(),
    requireModuleView: vi.fn(),
    getReadPool: vi.fn(),
    getPool: vi.fn(),
    putStorageFile: vi.fn(async (args: { subPath: string }) => ({
      subPath: args.subPath,
      storedInSharePoint: false,
      driveItemId: null,
    })),
    mapExtraAppUrl: vi.fn(async () => undefined),
    photoCreate: vi.fn(),
    photoFindMany: vi.fn(),
    logActionAudit: vi.fn(),
    mergeDetailingJobPhotoUrls: vi.fn(async () => true),
    parsePhotoUrls: vi.fn(() => [] as string[]),
  };
});

vi.mock('@/server/agreementSigning/store', () => ({
  getActiveForJob: m.active, getHistoryForJob: m.history, createPlacing: m.createPlacing,
}));
vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleAction: m.requireModuleAction,
  requireModuleView: m.requireModuleView,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', Int: 'Int', MAX: 'MAX' },
}));
vi.mock('@/server/sharepoint/store', () => ({
  putStorageFile: m.putStorageFile,
  mapExtraAppUrl: m.mapExtraAppUrl,
}));
vi.mock('@/server/db', () => ({
  db: { photo: { create: m.photoCreate, findMany: m.photoFindMany } },
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/detailingPhotos', () => ({
  mergeDetailingJobPhotoUrls: m.mergeDetailingJobPhotoUrls,
  parsePhotoUrls: m.parsePhotoUrls,
  removeDetailingJobPhoto: m.remove,
}));

import { makeScanPdf } from '../../../../../../tests/fixtures/agreementSigning/makeScanPdf';
import { resetAgreementSigningSchemaCache } from '@/server/agreementSigning/schema';
import { SigningError } from '@/server/agreementSigning/types';
import { DELETE, GET, POST } from './route';
import { isStorableAttachmentUrl, photoIdFromUploadUrl } from '@/lib/detailingAttachments';

const JOB_ID = 'JOB-1';
const params = Promise.resolve({ id: JOB_ID });
const USER = { userId: 7, email: 'cce@example.com', role: 'cce', roles: ['cce'], branchId: null };

/** Chainable mssql pool mock whose queries resolve to `rows` in call order. */
function makePool(rows: unknown[][] = [], ready = 1) {
  let i = 0;
  return { request: vi.fn(() => ({
    input: vi.fn().mockReturnThis(),
    query: vi.fn(async (sql: string) => ({ recordset: sql.includes('AS ready') ? [{ ready }] : rows[i++] ?? [] })),
  })) };
}

function makeFile(mime: string, size: number, name = 'photo.jpg'): File {
  return new File([new Uint8Array(size)], name, { type: mime });
}

function postReq(form: FormData): NextRequest {
  return new NextRequest('http://localhost/api/detailing/JOB-1/attachments', {
    method: 'POST',
    body: form,
  });
}

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.clearAllMocks();
  resetAgreementSigningSchemaCache();
  vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'false');
  m.active.mockResolvedValue(null);
  m.history.mockResolvedValue([]);
  m.createPlacing.mockResolvedValue({ id: 'sig1' });
  m.remove.mockResolvedValue({ removed: true, from: ['photo_urls'] });
  m.requireModuleAction.mockResolvedValue(USER);
  m.requireModuleView.mockResolvedValue(USER);
  m.mergeDetailingJobPhotoUrls.mockResolvedValue(true);
  m.getReadPool.mockResolvedValue(makePool([[{ id: JOB_ID }]]));
  // Same pool unless a test splits read and write.
  m.getPool.mockImplementation(() => m.getReadPool());
  let n = 0;
  m.photoCreate.mockImplementation(async () => ({ id: `photo${++n}` }));
});

describe('upload url guards', () => {
  it('accepts only app-relative upload paths', () => {
    expect(isStorableAttachmentUrl('/api/uploads/abc')).toBe(true);
    expect(isStorableAttachmentUrl('/uploads/breakdown-photos/x/y.jpg')).toBe(true);
    expect(isStorableAttachmentUrl('https://evil.example/x.jpg')).toBe(false);
    expect(isStorableAttachmentUrl('javascript:alert(1)')).toBe(false);
    expect(isStorableAttachmentUrl('/uploadsevil/x.jpg')).toBe(false);
  });

  it('extracts a photo id only from /api/uploads/<id>', () => {
    expect(photoIdFromUploadUrl('/api/uploads/abc123')).toBe('abc123');
    expect(photoIdFromUploadUrl('/uploads/claim-photos/a/b.jpg')).toBeNull();
    expect(photoIdFromUploadUrl('/api/uploads/../../etc/passwd')).toBeNull();
  });
});

describe('POST /api/detailing/[id]/attachments', () => {
  it('propagates the authz rejection status', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const fd = new FormData();
    fd.append('files', makeFile('image/jpeg', 10));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(403);
    expect(m.photoCreate).not.toHaveBeenCalled();
  });

  it('404 when the job does not exist', async () => {
    m.getReadPool.mockResolvedValue(makePool([[]]));
    const fd = new FormData();
    fd.append('files', makeFile('image/jpeg', 10));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(404);
  });

  it('400 when no file is provided', async () => {
    const res = await POST(postReq(new FormData()), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/No file/i);
  });

  it('400 when more than 10 files are sent', async () => {
    const fd = new FormData();
    for (let i = 0; i < 11; i++) fd.append('files', makeFile('image/jpeg', 10, `p${i}.jpg`));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Too many files/i);
    expect(m.putStorageFile).not.toHaveBeenCalled();
  });

  it('400 on a disallowed MIME type', async () => {
    const fd = new FormData();
    fd.append('files', makeFile('text/html', 10, 'x.html'));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not allowed/i);
    expect(m.photoCreate).not.toHaveBeenCalled();
  });

  it('400 when a file exceeds 10MB', async () => {
    const fd = new FormData();
    fd.append('files', makeFile('image/jpeg', 10 * 1024 * 1024 + 1));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/too large/i);
  });

  it('rejects the whole batch when any file is invalid', async () => {
    const fd = new FormData();
    fd.append('files', makeFile('image/png', 10, 'ok.png'));
    fd.append('files', makeFile('application/zip', 10, 'bad.zip'));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(400);
    expect(m.putStorageFile).not.toHaveBeenCalled();
  });

  it('stores images and a PDF, merges the minted urls and audits', async () => {
    const fd = new FormData();
    fd.append('files', makeFile('image/jpeg', 32, 'a.jpg'));
    fd.append('files', makeFile('application/pdf', 64, 'b.pdf'));
    const res = await POST(postReq(fd), { params });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.added).toBe(2);
    expect(body.data.urls).toEqual(['/api/uploads/photo1', '/api/uploads/photo2']);

    // Extension comes from the validated MIME, never the client filename.
    const paths = m.putStorageFile.mock.calls.map((c) => c[0].subPath);
    expect(paths[0]).toMatch(/^photos\/detailing\/\d+-[0-9a-f]{16}\.jpg$/);
    expect(paths[1]).toMatch(/\.pdf$/);

    expect(m.photoCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ category: 'detailing', uploadedByUserId: USER.userId }),
      }),
    );
    expect(m.mergeDetailingJobPhotoUrls).toHaveBeenCalledWith(JOB_ID, [
      '/api/uploads/photo1',
      '/api/uploads/photo2',
    ]);
    expect(m.logActionAudit).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({
        action: 'UPDATE',
        module: 'detailing',
        recordTable: 'fc_detailing_jobs',
        recordId: JOB_ID,
        summary: 'Uploaded 2 attachments',
      }),
    );
  });

  it('never derives the stored extension from the client filename', async () => {
    const fd = new FormData();
    fd.append('files', makeFile('image/png', 16, '../../escape.jpg.php'));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(201);
    expect(m.putStorageFile.mock.calls[0][0].subPath).toMatch(/^photos\/detailing\/[\w-]+\.png$/);
  });

  it('404 when the job disappears before the merge', async () => {
    m.mergeDetailingJobPhotoUrls.mockResolvedValue(false);
    const fd = new FormData();
    fd.append('files', makeFile('image/jpeg', 10));
    const res = await POST(postReq(fd), { params });
    expect(res.status).toBe(404);
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });
});

describe('GET /api/detailing/[id]/attachments', () => {
  const getReq = () =>
    new NextRequest('http://localhost/api/detailing/JOB-1/attachments', { method: 'GET' });

  it('propagates the authz rejection status', async () => {
    m.requireModuleView.mockRejectedValue(new m.AuthError('Not authenticated', 401));
    const res = await GET(getReq(), { params });
    expect(res.status).toBe(401);
  });

  it('404 when the job does not exist', async () => {
    m.getReadPool.mockResolvedValue(makePool([[]]));
    const res = await GET(getReq(), { params });
    expect(res.status).toBe(404);
  });

  it('returns an empty list without querying photos when only mobile paths exist', async () => {
    m.getReadPool.mockResolvedValue(makePool([[{ photo_urls: '[]' }]]));
    m.parsePhotoUrls.mockReturnValue(['/uploads/breakdown-photos/a/b.jpg']);
    const res = await GET(getReq(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([]);
    expect(m.photoFindMany).not.toHaveBeenCalled();
  });

  it('maps uploader name and time for web uploads', async () => {
    m.getReadPool.mockResolvedValue(makePool([[{ photo_urls: '[]' }]]));
    m.parsePhotoUrls.mockReturnValue(['/api/uploads/photo1', '/api/uploads/photo2']);
    m.photoFindMany.mockResolvedValue([
      {
        id: 'photo1',
        mimeType: 'image/jpeg',
        createdAt: new Date('2026-07-29T02:30:00Z'),
        uploadedBy: { fullName: 'Siti Rahman', email: 'siti@example.com' },
      },
      {
        id: 'photo2',
        mimeType: 'application/pdf',
        createdAt: new Date('2026-07-29T03:00:00Z'),
        uploadedBy: { fullName: '', email: 'ops@example.com' },
      },
    ]);

    const res = await GET(getReq(), { params });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data[0]).toEqual({
      url: '/api/uploads/photo1',
      mimeType: 'image/jpeg',
      uploadedBy: 'Siti Rahman',
      uploadedAt: '2026-07-29T02:30:00.000Z',
    });
    // Falls back to the email when the account carries no full name.
    expect(data[1].uploadedBy).toBe('ops@example.com');
    expect(m.photoFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['photo1', 'photo2'] } } }),
    );
  });
});

describe('agreement signing on job attachments', () => {
  const url = '/api/uploads/photo1';
  const job = { id: JOB_ID, job_type: 'Open Rental' };
  const linked = { id: 'sig1', originalUrl: url, originalPhotoId: 'photo1', status: 'awaiting' };
  const detach = (target = url) => DELETE(new NextRequest('http://localhost/', {
    method: 'DELETE', body: JSON.stringify({ url: target }),
  }), { params });
  async function upload(flags = '[0]', vector = false, mixed = false) {
    const fd = new FormData();
    if (mixed) fd.append('files', makeFile('image/jpeg', 20));
    fd.append('files', new File([new Uint8Array(await makeScanPdf({ vector }))], 'scan.pdf',
      { type: 'application/pdf' }));
    fd.append('signFlags', flags);
    return POST(postReq(fd), { params });
  }
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    m.getReadPool.mockResolvedValue(makePool([[job], [job], [job]]));
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());
  const delivered = (extra: object[] = []) => {
    const row = { workshop_scopes: JSON.stringify([
      { scope: 'OPEN/CLOSE JOB', deliveredAt: '2026-01-01' }, ...extra,
    ]) };
    m.getReadPool.mockResolvedValue(makePool([[row], [row], [row]]));
  };

  it('leaves every path unchanged when the flag is off even with the schema present', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'false');
    m.active.mockResolvedValue(linked);
    m.history.mockResolvedValue([linked]);
    m.parsePhotoUrls.mockReturnValue([]);
    expect(await (await upload('[0]')).json()).toEqual({ success: true, data: { added: 1, urls: [url] } });
    expect(await (await GET(new NextRequest('http://localhost/'), { params })).json())
      .toEqual({ success: true, data: [] });
    expect((await detach()).status).toBe(200);
    expect(m.active).not.toHaveBeenCalled();
    expect(m.history).not.toHaveBeenCalled();
    expect(m.createPlacing).not.toHaveBeenCalled();
  });

  it('accepts an untyped scanned .PDF for signing through multipart', async () => {
    const fd = new FormData();
    fd.append('files', new File([new Uint8Array(await makeScanPdf({}))], 'scan.PDF'));
    fd.append('signFlags', '[0]');
    const res = await POST(postReq(fd), { params });
    expect((await res.json()).signing).toEqual({ id: 'sig1', status: 'placing' });
    expect(m.putStorageFile).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'application/pdf' }));
  });

  it('refuses a fake untyped .pdf before storage', async () => {
    const fd = new FormData();
    fd.append('files', new File(['%PDF-bogus'], 'fake.pdf'));
    fd.append('signFlags', '[0]');
    expect((await POST(postReq(fd), { params })).status).toBe(400);
    expect(m.putStorageFile).not.toHaveBeenCalled();
  });

  it('omits the delivered warning when the signing did not start', async () => {
    delivered();
    const vector = await (await upload('[0]', true)).json();
    expect(vector.signing.error.code).toBe('AGREEMENT_SIGN_NOT_SCANNED');
    expect(vector).not.toHaveProperty('warning');
    delivered();
    m.createPlacing.mockRejectedValue(new SigningError('AGREEMENT_SIGN_ACTIVE_EXISTS'));
    const raced = await (await upload()).json();
    expect(raced.signing.error.code).toBe('AGREEMENT_SIGN_ACTIVE_EXISTS');
    expect(raced).not.toHaveProperty('warning');
  });

  it('does not warn while another handover visit is still undelivered', async () => {
    delivered([{ scope: 'Open Rental' }]);
    const body = await (await upload()).json();
    expect(body.signing).toEqual({ id: 'sig1', status: 'placing' });
    expect(body).not.toHaveProperty('warning');
  });

  it('returns no signing for an empty selection', async () => {
    const body = await (await upload('[]')).json();
    expect(body).toEqual({ success: true, data: { added: 1, urls: [url] } });
  });

  it('refuses a flagged image and a non Open Rental job but keeps the file', async () => {
    const fd = new FormData();
    fd.append('files', makeFile('image/jpeg', 20));
    fd.append('signFlags', '[0]');
    const image = await (await POST(postReq(fd), { params })).json();
    expect(image.signing.error.code).toBe('AGREEMENT_SIGN_INVALID_FLAGS');
    m.getReadPool.mockResolvedValue(makePool([[{ job_type: 'Repair' }], [{ job_type: 'Repair' }], []]));
    const other = await (await upload()).json();
    expect(other.signing.error.code).toBe('AGREEMENT_SIGN_NOT_OPEN_RENTAL');
    expect(other.data.urls).toEqual(['/api/uploads/photo2']);
    expect(m.createPlacing).not.toHaveBeenCalled();
  });

  it('checks links on the write pool before detaching', async () => {
    m.getReadPool.mockResolvedValue(makePool([], 0));
    m.getPool.mockResolvedValue(makePool([], 1));
    m.active.mockResolvedValue(linked);
    expect((await detach()).status).toBe(409);
  });

  it.each(['false', 'true'])('ignores flags without schema, enabled=%s', async enabled => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', enabled);
    m.getReadPool.mockResolvedValue(makePool([[job], [job], [job]], 0));
    m.parsePhotoUrls.mockReturnValue([]);
    expect(await (await upload('invalid')).json()).toEqual({ success: true, data: { added: 1, urls: [url] } });
    expect(await (await GET(new NextRequest('http://localhost/'), { params })).json()).toEqual({ success: true, data: [] });
    expect((await detach()).status).toBe(200);
    expect(m.active).not.toHaveBeenCalled();
    expect(m.createPlacing).not.toHaveBeenCalled();
  });

  it('starts placing only for the selected PDF after merging its URL', async () => {
    const res = await upload('[1]', false, true);
    expect(res.status).toBe(201);
    expect((await res.json()).signing).toEqual({ id: 'sig1', status: 'placing' });
    expect(m.createPlacing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      originalPhotoId: 'photo2', originalUrl: '/api/uploads/photo2', filename: 'scan.pdf',
    }));
    expect(m.mergeDetailingJobPhotoUrls).toHaveBeenCalledBefore(m.createPlacing);
  });

  it('keeps vector PDFs attached with the scanned-only explanation', async () => {
    const res = await upload('[0]', true);
    expect((await res.json()).signing).toEqual({ error: {
      code: 'AGREEMENT_SIGN_NOT_SCANNED', message: 'Only scanned PDFs can be signed on the phone for now.',
    } });
    expect(m.mergeDetailingJobPhotoUrls).toHaveBeenCalledWith(JOB_ID, [url]);
    expect(m.createPlacing).not.toHaveBeenCalled();
  });

  it('checks active before storage and still attaches the file on conflict', async () => {
    m.active.mockResolvedValue(linked);
    const res = await upload();
    expect(m.active).toHaveBeenCalledBefore(m.putStorageFile);
    expect((await res.json()).signing.error.code).toBe('AGREEMENT_SIGN_ACTIVE_EXISTS');
    expect(m.mergeDetailingJobPhotoUrls).toHaveBeenCalledWith(JOB_ID, [url]);
    expect(m.createPlacing).not.toHaveBeenCalled();
  });

  it('warns for an already delivered Open-Close visit', async () => {
    const row = { workshop_scopes: JSON.stringify([{ scope: 'OPEN/CLOSE JOB', deliveredAt: '2026-01-01' }]) };
    m.getReadPool.mockResolvedValue(makePool([[row], [row], [row]]));
    expect(await (await upload()).json()).toMatchObject({
      warning: 'LEG_ALREADY_DELIVERED', signing: { status: 'placing' },
    });
  });

  it.each(['malformed', '[-1]', '[1]', '[0,0]', '["0"]'])('keeps ordinary upload on invalid flags %s', async flags => {
    expect(await (await upload(flags)).json()).toMatchObject({
      success: true, data: { urls: [url] }, signing: { error: { code: 'AGREEMENT_SIGN_INVALID_FLAGS' } },
    });
    expect(m.createPlacing).not.toHaveBeenCalled();
  });

  it('blocks removal of either linked file and replaced originals but permits voided ones', async () => {
    m.active.mockResolvedValue({ ...linked, signedUrl: '/api/uploads/signed', status: 'signed',
      signatureUrl: '/uploads/signatures/sig.png' });
    for (const target of [url, '/api/uploads/signed', '/uploads/signatures/sig.png']) {
      const res = await detach(target);
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe('AGREEMENT_SIGN_LINKED');
    }
    m.active.mockResolvedValue(null);
    m.history.mockResolvedValue([{ ...linked, status: 'replaced' }]);
    expect((await detach()).status).toBe(409);
    expect(m.remove).not.toHaveBeenCalled();
    m.history.mockResolvedValue([{ ...linked, status: 'voided' }]);
    expect((await detach()).status).toBe(200);
  });

  it('projects active and historical tiles without private signing fields', async () => {
    const row = { status: 'FAILED', workshop_scopes: '[{"scope":"Open Rental","unsuccessful":true}]' };
    m.getReadPool.mockResolvedValue(makePool([[row], [row]]));
    m.parsePhotoUrls.mockReturnValue([url]);
    m.photoFindMany.mockResolvedValue([]);
    m.active.mockResolvedValue({ ...linked, status: 'signed', signedPhotoId: 'copy', signerNricLast4: '123X',
      signerName: 'Tester', stampStatus: 'done', unableReason: null });
    m.history.mockResolvedValue([{ ...linked, id: 'prior', originalPhotoId: 'old', status: 'replaced' }]);
    const { signings } = await (await GET(new NextRequest('http://localhost/'), { params })).json();
    const tile = { signingId: 'sig1', status: 'signed', signerName: 'Tester', stampStatus: 'done',
      unableReason: null, noOpenVisit: true, jobFailed: true };
    expect(signings).toEqual([{ ...tile, photoId: 'photo1', role: 'original' },
      { ...tile, photoId: 'copy', role: 'signed' }, expect.objectContaining({ photoId: 'old', status: 'replaced' })]);
  });
});
