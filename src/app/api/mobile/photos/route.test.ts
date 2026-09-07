import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

interface RecordedQuery {
  text: string;
  inputs: Record<string, unknown>;
}

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  attachClaimPhotos: vi.fn(),
  putUpload: vi.fn(),
  reportFindUnique: vi.fn(),
  reportFindFirst: vi.fn(),
  photoFindFirst: vi.fn(),
  photoCreate: vi.fn(),
  /** Per-call result for the write pool's `query` — override with mockResolvedValueOnce. */
  query: vi.fn(),
  queries: [] as RecordedQuery[],
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/server/customerClaims', () => ({
  attachClaimPhotos: m.attachClaimPhotos,
}));
vi.mock('@/server/sharepoint/store', () => ({
  putUpload: m.putUpload,
}));
vi.mock('@/server/db', () => ({
  db: {
    breakdownReport: { findUnique: m.reportFindUnique, findFirst: m.reportFindFirst },
    breakdownReportPhoto: { findFirst: m.photoFindFirst, create: m.photoCreate },
  },
}));
vi.mock('@/lib/db', () => {
  const makeRequest = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input(name: string, _type: unknown, value: unknown) {
        inputs[name] = value;
        return req;
      },
      query(text: string) {
        m.queries.push({ text, inputs });
        return m.query(text, inputs);
      },
    };
    return req;
  };
  const pool = { request: makeRequest };
  return {
    getPool: vi.fn(async () => pool),
    getReadPool: vi.fn(async () => pool),
    sql: { NVarChar: (n: number) => ({ type: 'NVarChar', n }) },
  };
});

import { POST } from './route';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function photoFile(name = 'p.jpg'): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type: 'image/jpeg' });
}

function upload(fields: Record<string, string>, file: File = photoFile()): NextRequest {
  const form = new FormData();
  form.append('photo', file);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return new NextRequest('http://x/api/mobile/photos', {
    method: 'POST',
    headers: { authorization: 'Bearer t' },
    body: form,
  });
}

/** The `relativeKey` handed to `putUpload` on the nth call. */
function relativeKey(call = 0): string {
  return m.putUpload.mock.calls[call][0].relativeKey as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.queries.length = 0;
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'runner@gbcr.com.sg' });
  m.putUpload.mockImplementation(async (args: { relativeKey: string }) => ({
    appUrl: `/uploads/${args.relativeKey}`,
    driveItemId: null,
    webUrl: null,
    storedInSharePoint: false,
  }));
  m.attachClaimPhotos.mockResolvedValue(1);
  m.reportFindUnique.mockResolvedValue(null);
  m.reportFindFirst.mockResolvedValue(null);
  m.photoFindFirst.mockResolvedValue(null);
  m.photoCreate.mockResolvedValue({ id: 1 });
  m.query.mockResolvedValue({ recordset: [], rowsAffected: [1] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/mobile/photos — auth and validation', () => {
  it('401 when unauthenticated', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    const res = await POST(upload({}));
    expect(res.status).toBe(401);
  });

  it('400 on a clientPhotoId that is not a safe id', async () => {
    const res = await POST(upload({ clientPhotoId: '../../etc/passwd' }));
    expect(res.status).toBe(400);
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('400 on an over-long clientPhotoId', async () => {
    const res = await POST(upload({ clientPhotoId: 'a'.repeat(121) }));
    expect(res.status).toBe(400);
    expect(m.putUpload).not.toHaveBeenCalled();
  });
});

describe('POST /api/mobile/photos — deterministic filenames', () => {
  it('names the stored file after the clientPhotoId', async () => {
    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));
    expect(res.status).toBe(201);
    expect(relativeKey()).toBe('breakdown-photos/unlinked/photo-abc.jpg');
  });

  it('names a claim photo after the clientPhotoId too', async () => {
    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-1' }));
    expect(res.status).toBe(201);
    expect(relativeKey()).toBe('claim-photos/unlinked/photo-abc.jpg');
  });

  it('falls back to a random filename when no clientPhotoId is sent', async () => {
    await POST(upload({ clientReportId: 'cr-1' }));
    await POST(upload({ clientReportId: 'cr-1' }));

    const first = relativeKey(0).split('/').pop()!.replace('.jpg', '');
    const second = relativeKey(1).split('/').pop()!.replace('.jpg', '');
    expect(first).toMatch(UUID_RE);
    expect(second).toMatch(UUID_RE);
    expect(first).not.toBe(second);
    expect(m.photoCreate).toHaveBeenCalledTimes(2);
  });
});

describe('POST /api/mobile/photos — replay dedupe', () => {
  it('a replayed breakdown photo returns the same URL and inserts no second row', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));
    const firstUrl = (await first.json()).data as string;

    // The replay finds the row the first POST wrote.
    m.photoFindFirst.mockResolvedValueOnce({ id: 1, url: firstUrl });
    const second = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));

    expect(second.status).toBe(201);
    expect((await second.json()).data).toBe(firstUrl);
    expect(m.photoCreate).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[mobile-photos] duplicate upload deduped', {
      clientPhotoId: 'photo-abc',
    });
  });

  it('guards the unlinked-claim insert with a NOT EXISTS on client_claim_id + url', async () => {
    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-1' }));
    expect(res.status).toBe(201);

    const insert = m.queries.find((q) => /INSERT INTO fc_customer_claim_photos/i.test(q.text));
    expect(insert).toBeDefined();
    expect(insert!.text).toMatch(/WHERE NOT EXISTS/i);
    expect(insert!.inputs).toMatchObject({
      client_claim_id: 'cc-1',
      url: '/uploads/claim-photos/unlinked/photo-abc.jpg',
    });
  });

  it('a replayed unlinked-claim photo inserts nothing and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The guarded INSERT matches nothing to insert — the row already exists.
    m.query.mockResolvedValueOnce({ recordset: [], rowsAffected: [0] });

    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-1' }));

    expect(res.status).toBe(201);
    expect((await res.json()).data).toBe('/uploads/claim-photos/unlinked/photo-abc.jpg');
    expect(warn).toHaveBeenCalledWith('[mobile-photos] duplicate upload deduped', {
      clientPhotoId: 'photo-abc',
    });
  });

  it('a replayed linked-claim photo warns when attachClaimPhotos inserted nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    m.attachClaimPhotos.mockResolvedValueOnce(0);

    const res = await POST(upload({ clientPhotoId: 'photo-abc', claimId: 'CLM-1' }));

    expect(res.status).toBe(201);
    expect(m.attachClaimPhotos).toHaveBeenCalledWith('CLM-1', [
      '/uploads/claim-photos/CLM-1/photo-abc.jpg',
    ]);
    expect(warn).toHaveBeenCalledWith('[mobile-photos] duplicate upload deduped', {
      clientPhotoId: 'photo-abc',
    });
  });

  it('does not warn on the first delivery of a photo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));
    expect(warn).not.toHaveBeenCalled();
  });
});
