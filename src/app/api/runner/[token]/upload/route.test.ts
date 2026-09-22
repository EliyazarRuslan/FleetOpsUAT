import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import sharp from 'sharp';
import { verifyRunnerAttachment } from '@/server/runnerAttachments';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  put: vi.fn(),
  getPhotoStore: vi.fn(() => ({ put: m.put })),
  PHOTO_KINDS: ['EXPENSE_VEH', 'EXPENSE_RPL', 'CHECKLIST_FRONT', 'CHECKLIST_BACK'],
  ALLOWED_MIMES: new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic']),
  MAX_PHOTO_BYTES: 5 * 1024 * 1024,
}));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int' },
}));

vi.mock('@/lib/photoStore', () => ({
  getPhotoStore: m.getPhotoStore,
  PHOTO_KINDS: m.PHOTO_KINDS,
  ALLOWED_MIMES: m.ALLOWED_MIMES,
  MAX_PHOTO_BYTES: m.MAX_PHOTO_BYTES,
}));

import { POST } from './route';

function makePool(rows: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rows[i++] || [] })),
      };
      return c;
    }),
  };
}

const TOKEN = 'tokenABC';
const params = Promise.resolve({ token: TOKEN });

function uploadReq(form: FormData, opts: { authed?: boolean; size?: number } = {}) {
  const headers = new Headers();
  if (opts.authed !== false) headers.set('cookie', `rt_${TOKEN}=${TOKEN}`);
  const req = new NextRequest('http://localhost/api/runner/T/upload', {
    method: 'POST',
    headers,
    body: form,
  });
  return req;
}

function makeFile(mime: string, size: number, name = 'photo.jpg'): File {
  const data = new Uint8Array(size);
  return new File([data], name, { type: mime });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('JWT_SECRET', 'synthetic-runner-secret-000000000000000000');
  m.put.mockResolvedValue({
    storagePath: '/local/path.jpg',
    storageType: 'LOCAL',
    sizeBytes: 100,
    mimeType: 'image/jpeg',
  });
});

afterEach(() => vi.unstubAllEnvs());

describe('POST /api/runner/[token]/upload', () => {
  it('401 when cookie missing', async () => {
    const fd = new FormData();
    fd.append('kind', 'EXPENSE_VEH');
    fd.append('file', makeFile('image/jpeg', 100));
    const res = await POST(uploadReq(fd, { authed: false }), { params });
    expect(res.status).toBe(401);
  });

  it('400 when kind invalid', async () => {
    const fd = new FormData();
    fd.append('kind', 'BOGUS');
    fd.append('file', makeFile('image/jpeg', 100));
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(400);
  });

  it('400 when file missing', async () => {
    const fd = new FormData();
    fd.append('kind', 'EXPENSE_VEH');
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(400);
  });

  it('400 when mime not allowed', async () => {
    const fd = new FormData();
    fd.append('kind', 'EXPENSE_VEH');
    fd.append('file', makeFile('application/pdf', 100, 'doc.pdf'));
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(400);
  });

  it('413 when file exceeds MAX_PHOTO_BYTES', async () => {
    const fd = new FormData();
    fd.append('kind', 'EXPENSE_VEH');
    fd.append('file', makeFile('image/jpeg', 6 * 1024 * 1024));
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(413);
  });

  it('404 when token not found', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    const fd = new FormData();
    fd.append('kind', 'EXPENSE_VEH');
    fd.append('file', makeFile('image/jpeg', 1000));
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(404);
  });

  it('403 when token revoked', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: TOKEN, job_id: 'J', expires_at: null, revoked_at: new Date() }]]),
    );
    const fd = new FormData();
    fd.append('kind', 'EXPENSE_VEH');
    fd.append('file', makeFile('image/jpeg', 1000));
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(403);
  });

  it('200 happy path — calls store.put and returns ref', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: TOKEN, job_id: 'JOB-1', expires_at: null, revoked_at: null }]]),
    );
    const fd = new FormData();
    fd.append('kind', 'CHECKLIST_FRONT');
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } }).png().toBuffer();
    fd.append('file', new File([new Uint8Array(png)], 'p.png', { type: 'image/png' }));
    const res = await POST(uploadReq(fd), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.kind).toBe('CHECKLIST_FRONT');
    expect(body.data.storageType).toBe('LOCAL');
    expect((await sharp(m.put.mock.calls[0][3]).metadata()).format).toBe('jpeg');
    await expect(verifyRunnerAttachment(body.data.attachmentRef, 'JOB-1', TOKEN)).resolves.toMatchObject({
      jobId: 'JOB-1', token: TOKEN, kind: 'CHECKLIST_FRONT', storagePath: '/local/path.jpg', mimeType: 'image/jpeg',
    });
    expect(m.put).toHaveBeenCalledWith(
      'JOB-1',
      TOKEN,
      'CHECKLIST_FRONT',
      expect.anything(),
      'image/jpeg',
      null,
    );
  });
});
