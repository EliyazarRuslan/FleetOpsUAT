import { describe, it, expect, vi, beforeEach } from 'vitest';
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
    requireModuleAction: vi.fn(),
    requireModuleView: vi.fn(),
    getReadPool: vi.fn(),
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

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleAction: m.requireModuleAction,
  requireModuleView: m.requireModuleView,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getReadPool,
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
}));

import { GET, POST } from './route';
import { isStorableAttachmentUrl, photoIdFromUploadUrl } from '@/lib/detailingAttachments';

const JOB_ID = 'JOB-1';
const params = Promise.resolve({ id: JOB_ID });
const USER = { userId: 7, email: 'cce@example.com', role: 'cce', roles: ['cce'], branchId: null };

/** Chainable mssql pool mock whose queries resolve to `rows` in call order. */
function makePool(rows: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rows[i++] ?? [], rowsAffected: [0] })),
      };
      return c;
    }),
  };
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

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(USER);
  m.requireModuleView.mockResolvedValue(USER);
  m.mergeDetailingJobPhotoUrls.mockResolvedValue(true);
  m.getReadPool.mockResolvedValue(makePool([[{ id: JOB_ID }]]));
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
