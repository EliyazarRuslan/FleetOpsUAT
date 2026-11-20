import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { ConditionError } from '@/server/vehicleCondition/errors';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  putUpload: vi.fn(),
  conditionEnabled: vi.fn(),
  hasSchema: vi.fn(),
  checkRateLimit: vi.fn(),
  getContext: vi.fn(),
  link: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: m.putUpload }));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/customerClaims', () => ({ attachClaimPhotos: vi.fn() }));
vi.mock('@/server/vehicleReadings/store', () => ({ attachReadingPhoto: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(async () => ({})), getReadPool: vi.fn(async () => ({})), sql: {} }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: m.conditionEnabled }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.hasSchema }));
vi.mock('@/server/vehicleCondition/store.photos', () => ({
  getConditionPhotoContext: m.getContext,
  linkConditionPhoto: m.link,
}));

import { POST } from './route';

const PHOTO_ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
const COND_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const MARK_ID = '11111111-2222-4333-8444-555555555555';
let jpeg: Buffer;

beforeAll(async () => {
  jpeg = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#cccccc' } }).jpeg().toBuffer();
});

function ctx(over: Record<string, unknown> = {}) {
  return {
    vehicleNumber: 'SNB4821K', inspectorName: 'Ahmad Tan', locked: false, voucherStatus: 'DRAFT',
    gps: { status: 'OK', lat: 1.3, lng: 103.8, accuracyM: 20 }, existing: null, ...over,
  };
}

function upload(fields: Record<string, string>, bytes: Buffer | Uint8Array = jpeg, type = 'image/jpeg'): NextRequest {
  const form = new FormData();
  form.append('photo', new File([new Uint8Array(bytes)], 'p.jpg', { type }));
  const all = { category: 'vehicle-condition', clientPhotoId: PHOTO_ID, conditionId: COND_ID, kind: 'MARK', ...fields };
  for (const [k, v] of Object.entries(all)) form.append(k, v);
  return new NextRequest('http://x/api/mobile/photos', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', fullName: 'Ahmad Tan', role: 'ccr' });
  m.conditionEnabled.mockReturnValue(true);
  m.hasSchema.mockResolvedValue(true);
  m.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 199, resetIn: 900_000, justTripped: false });
  m.getContext.mockResolvedValue(ctx());
  m.link.mockResolvedValue({ created: true });
  m.putUpload.mockImplementation(async (args: { relativeKey: string }) => ({
    appUrl: `/uploads/${args.relativeKey}`, driveItemId: null, webUrl: null, storedInSharePoint: false,
  }));
});

describe('POST /api/mobile/photos — vehicle-condition', () => {
  it('404 when the flag is off (nothing stored)', async () => {
    m.conditionEnabled.mockReturnValue(false);
    expect((await POST(upload({}))).status).toBe(404);
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('404 when the schema is not migrated', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect((await POST(upload({}))).status).toBe(404);
  });

  it('404 for a foreign condition', async () => {
    m.getContext.mockRejectedValue(new ConditionError('NOT_FOUND', 'Voucher or condition not found'));
    const res = await POST(upload({}));
    expect(res.status).toBe(404);
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('400 on a bad markId / non-uuid ids / unknown kind', async () => {
    const cases: Record<string, string>[] = [{ markId: 'nope' }, { clientPhotoId: '../x' }, { conditionId: 'abc' }, { kind: 'SELFIE' }];
    for (const fields of cases) {
      expect((await POST(upload(fields))).status).toBe(400);
    }
    expect(m.getContext).not.toHaveBeenCalled();
  });

  it('429 past the per-user rate limit, keyed by the caller with the condition policy', async () => {
    m.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetIn: 30_000, justTripped: true });
    const res = await POST(upload({}));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(m.checkRateLimit).toHaveBeenCalledWith('mobile-condition-photo:mu-1', { max: 200, windowMs: 900_000 });
  });

  it('409 for a new photo on a locked section', async () => {
    m.getContext.mockResolvedValue(ctx({ locked: true }));
    const res = await POST(upload({}));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SECTION_LOCKED');
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('replay of a linked photo returns the same stamped url (200) even after the section locked', async () => {
    const existing = { conditionId: COND_ID, url: `/uploads/vehicle-condition/${COND_ID}/mu-1/${PHOTO_ID}.jpg`, originalUrl: '/uploads/o.jpg' };
    m.getContext.mockResolvedValue(ctx({ locked: true, voucherStatus: 'SIGNED', existing }));
    const res = await POST(upload({}));
    expect(res.status).toBe(200);
    // The unstamped original (full EXIF) is staff-only: never in a mobile answer.
    expect(await res.json()).toEqual({ success: true, data: existing.url });
    expect(m.putUpload).not.toHaveBeenCalled();
    expect(m.link).not.toHaveBeenCalled();
  });

  it('409 when the photo id is already linked to another condition', async () => {
    m.getContext.mockResolvedValue(ctx({ existing: { conditionId: MARK_ID, url: '/uploads/a.jpg', originalUrl: null } }));
    expect((await POST(upload({}))).status).toBe(409);
  });

  it('stamps, stores both copies at deterministic keys and links with server time + form GPS', async () => {
    const before = Date.now();
    const res = await POST(upload({ markId: MARK_ID, angle: 'front left', lat: '1.35', lng: '103.81', accuracyM: '8', takenAt: '2020-01-01T00:00:00Z' }));
    expect(res.status).toBe(201);
    const keys = m.putUpload.mock.calls.map((c) => c[0].relativeKey);
    expect(await res.json()).toEqual({ success: true, data: `/uploads/${keys[0]}` });
    expect(keys).toEqual([
      `vehicle-condition/${COND_ID}/mu-1/${PHOTO_ID}.jpg`,
      `vehicle-condition/${COND_ID}/mu-1/${PHOTO_ID}.orig.jpg`,
    ]);
    expect(m.putUpload.mock.calls[1][0].buffer.equals(jpeg)).toBe(true);
    expect(m.putUpload.mock.calls[0][0].buffer.equals(jpeg)).toBe(false);
    const [userId, input] = m.link.mock.calls[0];
    expect(userId).toMatchObject({ mobileUserId: 'mu-1' });
    expect(input).toMatchObject({
      photoId: PHOTO_ID, conditionId: COND_ID, markId: MARK_ID, kind: 'MARK', angle: 'front left',
      url: `/uploads/${keys[0]}`, originalUrl: `/uploads/${keys[1]}`, gpsLat: 1.35, gpsLng: 103.81,
    });
    const taken = Date.parse(input.takenAt);
    expect(taken).toBeGreaterThanOrEqual(before - 1000);
    expect(taken).toBeLessThanOrEqual(Date.now());
  });

  it('falls back to the condition row GPS when the form has none', async () => {
    await POST(upload({}));
    expect(m.link.mock.calls[0][1]).toMatchObject({ gpsLat: 1.3, gpsLng: 103.8, markId: null, angle: null });
  });

  it('415 for a non-image body and for video types', async () => {
    expect((await POST(upload({}, Buffer.from('hello world, not a jpeg')))).status).toBe(415);
    expect((await POST(upload({}, jpeg, 'video/mp4'))).status).toBe(415);
    expect(m.link).not.toHaveBeenCalled();
  });

  it('regression: a condition / mark not synced yet → 503 PENDING with Retry-After (the phone retries; nothing parked)', async () => {
    m.getContext.mockRejectedValueOnce(new ConditionError('PENDING', 'not synced'));
    const res = await POST(upload({}));
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('2');
    expect(await res.json()).toMatchObject({ code: 'PENDING' });
    m.link.mockRejectedValueOnce(new ConditionError('PENDING', 'mark not synced'));
    expect((await POST(upload({ markId: MARK_ID }))).status).toBe(503);
  });

  it('maps a store error raised under locks (lock race) to its status', async () => {
    m.link.mockRejectedValue(new ConditionError('SECTION_LOCKED', 'locked'));
    const res = await POST(upload({}));
    expect(res.status).toBe(409);
  });
});

describe('POST /api/mobile/photos — walk-around set (damage billing)', () => {
  const existing = { conditionId: COND_ID, url: `/uploads/vehicle-condition/${COND_ID}/mu-1/${PHOTO_ID}.jpg`, originalUrl: '/uploads/o.jpg' };
  const walk = (extra: Record<string, string> = {}) => upload({ kind: 'WALKAROUND', angle: 'FRONT', ...extra });
  beforeEach(() => vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true'));
  afterEach(() => vi.unstubAllEnvs());

  it('stores a first shot at the deterministic key with its angle', async () => {
    expect((await POST(walk())).status).toBe(201);
    expect(m.putUpload.mock.calls[0][0].relativeKey).toBe(`vehicle-condition/${COND_ID}/mu-1/${PHOTO_ID}.jpg`);
    expect(m.link.mock.calls[0][1]).toMatchObject({ kind: 'WALKAROUND', angle: 'FRONT', markId: null });
  });

  it('a retake of a linked id on an open leg re-stamps under a new key and relinks (replace)', async () => {
    m.getContext.mockResolvedValue(ctx({ existing }));
    m.link.mockResolvedValue({ created: false, replaced: true });
    const res = await POST(walk());
    expect(res.status).toBe(200);
    const key = m.putUpload.mock.calls[0][0].relativeKey as string;
    expect(key).toMatch(new RegExp(`/mu-1/${PHOTO_ID}-r\\d+\\.jpg$`));
    expect((await res.json()).data).toBe(`/uploads/${key}`);
    expect(m.link.mock.calls[0][1]).toMatchObject({ photoId: PHOTO_ID, url: `/uploads/${key}` });
  });

  it('after the lock a known id is a plain replay (never replaces signed evidence)', async () => {
    m.getContext.mockResolvedValue(ctx({ existing, locked: true }));
    const res = await POST(walk());
    expect(await res.json()).toEqual({ success: true, data: existing.url });
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('400 for an unknown angle or a walk-around shot tied to a mark', async () => {
    expect((await POST(walk({ angle: 'ROOF' }))).status).toBe(400);
    expect((await POST(walk({ markId: MARK_ID }))).status).toBe(400);
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('flag off: a WALKAROUND upload is deduped and any angle is accepted, as before', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.getContext.mockResolvedValue(ctx({ existing }));
    expect(await (await POST(walk({ angle: 'ROOF' }))).json()).toEqual({ success: true, data: existing.url });
    expect(m.putUpload).not.toHaveBeenCalled();
  });
});

describe('POST /api/mobile/photos — walk-around set (pre-open only)', () => {
  const existing = { conditionId: COND_ID, url: `/uploads/vehicle-condition/${COND_ID}/mu-1/${PHOTO_ID}.jpg`, originalUrl: '/uploads/o.jpg' };
  const walk = (extra: Record<string, string> = {}) => upload({ kind: 'WALKAROUND', angle: 'FRONT', ...extra });
  beforeEach(() => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('400 for an unknown angle or a walk-around shot tied to a mark', async () => {
    expect((await POST(walk({ angle: 'ROOF' }))).status).toBe(400);
    expect((await POST(walk({ markId: MARK_ID }))).status).toBe(400);
    expect(m.putUpload).not.toHaveBeenCalled();
  });

  it('a retake of a linked id on an open leg re-stamps and relinks (replace)', async () => {
    m.getContext.mockResolvedValue(ctx({ existing }));
    m.link.mockResolvedValue({ created: false, replaced: true });
    const res = await POST(walk());
    expect(res.status).toBe(200);
    expect(m.putUpload.mock.calls[0][0].relativeKey).toMatch(new RegExp(`/mu-1/${PHOTO_ID}-r\\d+\\.jpg$`));
  });
});
