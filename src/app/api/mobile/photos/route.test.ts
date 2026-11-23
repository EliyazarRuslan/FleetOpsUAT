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
  attachReadingPhoto: vi.fn(),
  attachJobPhoto: vi.fn(),
}));

vi.mock('@/server/vehicleReadings/store', () => ({ attachReadingPhoto: m.attachReadingPhoto }));
vi.mock('./jobAttach', async (orig) => ({ ...(await orig<typeof import('./jobAttach')>()), attachJobPhoto: m.attachJobPhoto }));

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
  return new File([Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z', 'base64')], name, { type: 'image/jpeg' });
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
  it('names the stored file after the caller and the clientPhotoId', async () => {
    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));
    expect(res.status).toBe(201);
    expect(relativeKey()).toBe('breakdown-photos/unlinked/mu-1/photo-abc.jpg');
  });

  it('names a claim photo after the caller and the clientPhotoId too', async () => {
    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-1' }));
    expect(res.status).toBe(201);
    expect(relativeKey()).toBe('claim-photos/unlinked/mu-1/photo-abc.jpg');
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
      url: '/uploads/claim-photos/unlinked/mu-1/photo-abc.jpg',
    });
  });

  it('a replayed unlinked-claim photo inserts nothing and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The guarded INSERT matches nothing to insert — the row already exists.
    m.query.mockResolvedValueOnce({ recordset: [], rowsAffected: [0] });

    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-1' }));

    expect(res.status).toBe(201);
    expect((await res.json()).data).toBe('/uploads/claim-photos/unlinked/mu-1/photo-abc.jpg');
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
      '/uploads/claim-photos/CLM-1/mu-1/photo-abc.jpg',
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

/**
 * `unlinked/` is shared by every mobile user, and `clientPhotoId` is
 * client-controlled, so the deterministic name MUST be scoped by the
 * authenticated caller: otherwise a guessed id lets one runner overwrite
 * another's bytes while the DB guards (keyed on a different claim/report)
 * happily insert a row pointing at them.
 */
describe('POST /api/mobile/photos — the storage key is scoped by the caller', () => {
  it('two users sending the SAME clientPhotoId get different files and both rows', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));

    m.getMobileUserFromRequest.mockResolvedValueOnce({ id: 'mu-2', email: 'other@gbcr.com.sg' });
    await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-2' }));

    expect(relativeKey(0)).toBe('breakdown-photos/unlinked/mu-1/photo-abc.jpg');
    expect(relativeKey(1)).toBe('breakdown-photos/unlinked/mu-2/photo-abc.jpg');
    expect(m.photoCreate).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('two users sending the same clientPhotoId for an unlinked CLAIM also stay separate', async () => {
    await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-1' }));

    m.getMobileUserFromRequest.mockResolvedValueOnce({ id: 'mu-2', email: 'other@gbcr.com.sg' });
    await POST(upload({ clientPhotoId: 'photo-abc', clientClaimId: 'cc-2' }));

    expect(relativeKey(0)).toBe('claim-photos/unlinked/mu-1/photo-abc.jpg');
    expect(relativeKey(1)).toBe('claim-photos/unlinked/mu-2/photo-abc.jpg');
  });

  it('the same user replaying the same clientPhotoId still lands on one file and one row', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));
    const firstUrl = (await first.json()).data as string;

    m.photoFindFirst.mockResolvedValueOnce({ id: 1, url: firstUrl });
    const second = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));

    expect(relativeKey(0)).toBe(relativeKey(1));
    expect((await second.json()).data).toBe(firstUrl);
    expect(m.photoCreate).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[mobile-photos] duplicate upload deduped', {
      clientPhotoId: 'photo-abc',
    });
  });

  it('a user id that is not a safe id never reaches the path — it is hashed', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce({
      id: '../../etc/passwd',
      email: 'legacy@gbcr.com.sg',
    });

    const res = await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));

    expect(res.status).toBe(201);
    const key = relativeKey();
    expect(key).not.toContain('..');
    expect(key).toMatch(/^breakdown-photos\/unlinked\/[0-9a-f]{32}\/photo-abc\.jpg$/);
  });

  it('the hashed owner segment is stable, so a replay from that user still dedupes', async () => {
    const legacy = { id: '../../etc/passwd', email: 'legacy@gbcr.com.sg' };
    m.getMobileUserFromRequest.mockResolvedValueOnce(legacy);
    await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));
    m.getMobileUserFromRequest.mockResolvedValueOnce(legacy);
    await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));

    expect(relativeKey(0)).toBe(relativeKey(1));
  });
  it('folds the owner into the SharePoint filename, whose namespace is flat', async () => {
    await POST(upload({ clientPhotoId: 'photo-abc', clientReportId: 'cr-1' }));

    expect(m.putUpload.mock.calls[0][0].sharePointFileName).toBe('mu-1-photo-abc.jpg');
  });

  it('sends no SharePoint filename override on the legacy no-id path', async () => {
    await POST(upload({ clientReportId: 'cr-1' }));

    expect(m.putUpload.mock.calls[0][0].sharePointFileName).toBeUndefined();
  });
});

describe('POST /api/mobile/photos — dashboard reading photo', () => {
  it('links the upload to its reading by device reading id', async () => {
    const res = await POST(upload({ readingKey: 'rd_1', jobId: 'job-1' }));
    expect(res.status).toBe(201);
    expect(m.attachReadingPhoto).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ clientReadingId: 'rd_1', mobileUserId: 'mu-1' }));
  });

  it('400 on an unsafe reading id', async () => {
    const res = await POST(upload({ readingKey: '../x' }));
    expect(res.status).toBe(400);
    expect(m.attachReadingPhoto).not.toHaveBeenCalled();
  });

  it('does not touch readings for an ordinary photo', async () => {
    await POST(upload({ jobId: 'job-1' }));
    expect(m.attachReadingPhoto).not.toHaveBeenCalled();
  });
});

describe('VAPT upload content validation', () => {
  it.each(['<html><script>alert(1)</script></html>', '<svg onload="alert(1)"/>'])('rejects markup disguised as an image: %s', async (body) => {
    const res = await POST(upload({}, new File([body], 'fake.png', { type: 'image/png' })));
    expect(res.status).toBe(415);
    expect(m.putUpload).not.toHaveBeenCalled();
    expect(m.photoCreate).not.toHaveBeenCalled();
  });

  it('rejects a corrupt JPEG with a plausible signature', async () => {
    const res = await POST(upload({}, new File([new Uint8Array([255,216,255,224,0,16,74,70,73,70])], 'fake.jpg', { type: 'image/jpeg' })));
    expect(res.status).toBe(415);
    expect(m.putUpload).not.toHaveBeenCalled();
  });
});

describe('POST /api/mobile/photos — a job photo is attached as it is stored', () => {
  beforeEach(() => {
    m.attachJobPhoto.mockResolvedValue('attached');
  });

  it('attaches to the job and the named group, by the stored url', async () => {
    const res = await POST(upload({ jobId: 'job-7', photoGroup: 'replacement', clientPhotoId: 'ph_1', vehicleNumber: 'SMD6240J' }));
    expect(res.status).toBe(201);
    const url = (await res.json()).data as string;
    expect(m.attachJobPhoto).toHaveBeenCalledWith('job-7', expect.objectContaining({ id: 'mu-1' }), 'replacement', url);
  });

  it('attaches a visit photo the same way', async () => {
    await POST(upload({ jobId: 'job-7', photoGroup: 'visit' }));
    expect(m.attachJobPhoto).toHaveBeenCalledWith('job-7', expect.anything(), 'visit', expect.stringMatching(/^\/uploads\//));
  });

  it.each([
    ['no group (an older app, a receipt, a signature)', { jobId: 'job-7' }],
    ['no job', { photoGroup: 'replacement' }],
    ['a group the form does not have', { jobId: 'job-7', photoGroup: 'boot' }],
  ])('stores the photo and attaches nothing with %s', async (_label, fields) => {
    const res = await POST(upload(fields));
    expect(res.status).toBe(201);
    expect(m.attachJobPhoto).not.toHaveBeenCalled();
  });

  it('still answers 201 for a caller who is not on the job (stored, not attached)', async () => {
    m.attachJobPhoto.mockResolvedValue('not-on-job');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await POST(upload({ jobId: 'job-7', photoGroup: 'visit' }));
    expect(res.status).toBe(201);
    expect(warn).toHaveBeenCalled();
  });

  it('answers 500 when the attach fails, so the phone keeps the photo and sends it again', async () => {
    m.attachJobPhoto.mockRejectedValue(new Error('deadlock'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(upload({ jobId: 'job-7', photoGroup: 'visit', clientPhotoId: 'ph_2' }));
    expect(res.status).toBe(500);
  });
});
