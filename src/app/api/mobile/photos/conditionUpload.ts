// `category=vehicle-condition` branch of POST /api/mobile/photos (plan Task 2.1,
// spec §6.7 + §7). Fields: `clientPhotoId` (uuid v4, the photo row id),
// `conditionId` (uuid v4), `markId?` (uuid v4), `kind` (PHOTO_KINDS), `angle?`,
// and optional `lat` / `lng` / `accuracyM` from the device at capture.
//
// Flow: flag + schema gate (404) → per-user rate limit (429) → validation (400)
// → ownership pre-check (404) → replay of an already-linked clientPhotoId
// returns the stamped url (200; the original stays staff-only) even if the section locked meanwhile (photo
// taken before signing, synced after) → locked / non-draft (409) → stamp
// (sharp, SERVER clock; 415 if not decodable) → store stamped + original at
// deterministic owner-scoped keys → linkConditionPhoto (re-verifies under
// locks; idempotent by id). Deterministic keys + idempotent link make a replay
// after a partial failure converge on the same urls.
import { NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { isWalkaroundAngle } from '@/lib/damageBilling/walkaround';
import { IMAGE_MAX_BYTES, isVideoMime } from '@/lib/mediaKind';
import { walkaroundSetEnabled } from '@/lib/preopen/walkaroundFlag';
import { checkRateLimit } from '@/lib/rate-limit';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { photoInputSchema } from '@/lib/vehicleCondition/schemas';
import { putUpload } from '@/server/sharepoint/store';
import { ConditionError } from '@/server/vehicleCondition/errors';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { parseFormGps, pickStampGps, stampConditionPhoto, UnsupportedImageError } from '@/server/vehicleCondition/stamp';
import { getConditionPhotoContext, linkConditionPhoto } from '@/server/vehicleCondition/store.photos';
import { voucherCallerOf } from '@/server/vehicleVoucherForms/access';
import { isSafePhotoUrl } from '@/server/vehicleHistory/util';
import { storageKeyFor } from './storageKey';

export const CONDITION_CATEGORY = 'vehicle-condition';
export const CONDITION_PHOTO_RATE = { max: 200, windowMs: 15 * 60 * 1000 } as const;

export interface ConditionUploader {
  id: string;
  /** With the name, what the job rule matches a second CCR on (voucherAccess.ts). */
  email?: string | null;
  fullName?: string | null;
  role?: string | null;
}

interface ConditionUploadArgs {
  form: FormData;
  file: File;
  mime: string;
  user: ConditionUploader;
}

const fail = (status: number, error: string, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

const field = (form: FormData, name: string): string | undefined => {
  const v = form.get(name);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

export function isConditionCategory(form: FormData): boolean {
  return field(form, 'category') === CONDITION_CATEGORY;
}

/** `Ahmad Tan (CCR)` — the role is the mobile role code, upper-cased. */
export function inspectorLabel(name: string | null | undefined, role: string | null | undefined): string {
  const who = (name ?? '').trim() || 'Unknown';
  const r = (role ?? '').trim().replace(/_/g, ' ').toUpperCase();
  return r ? `${who} (${r})` : who;
}

function parseFields(form: FormData) {
  return photoInputSchema.safeParse({
    id: field(form, 'clientPhotoId'),
    conditionId: field(form, 'conditionId'),
    markId: field(form, 'markId') ?? null,
    kind: field(form, 'kind'),
    angle: field(form, 'angle'),
  });
}

function fileProblem(file: File, mime: string): NextResponse | null {
  if (isVideoMime(mime) || !mime.startsWith('image/')) return fail(415, `Unsupported file type: ${mime}`);
  if (file.size > IMAGE_MAX_BYTES) return fail(413, `File exceeds ${Math.round(IMAGE_MAX_BYTES / (1024 * 1024))}MB limit`);
  return null;
}

async function storeBoth(
  conditionId: string, ownerId: string, photoId: string, plate: string,
  stamp: Awaited<ReturnType<typeof stampConditionPhoto>>,
): Promise<{ url: string; originalUrl: string }> {
  const bucket = `vehicle-condition/${conditionId}`;
  // `photoId` is the clientPhotoId, or `{id}-r{ms}` for a walk-around retake
  // (a new url, so no cache keeps showing the replaced shot).
  const stampedKey = storageKeyFor(bucket, ownerId, photoId, 'jpg');
  const origKey = storageKeyFor(bucket, ownerId, photoId, `orig.${stamp.originalExtension}`);
  const common = { category: CONDITION_CATEGORY, vehicleNumber: plate || null };
  const [stamped, original] = await Promise.all([
    putUpload({
      ...common, buffer: stamp.stamped, mimeType: stamp.contentType, extension: 'jpg',
      relativeKey: stampedKey.relativeKey, sharePointFileName: stampedKey.sharePointFileName,
    }),
    putUpload({
      ...common, buffer: stamp.original, mimeType: stamp.originalContentType, extension: stamp.originalExtension,
      relativeKey: origKey.relativeKey, sharePointFileName: origKey.sharePointFileName,
    }),
  ]);
  if (!isSafePhotoUrl(stamped.appUrl) || !isSafePhotoUrl(original.appUrl)) {
    throw new Error(`[mobile-photos] condition upload produced an unsafe url: ${stamped.appUrl}`);
  }
  return { url: stamped.appUrl, originalUrl: original.appUrl };
}

/** Retry-After for PENDING: the editor's autosave debounce is ~1.2 s. */
export const PENDING_RETRY_AFTER_S = 2;

type Input = NonNullable<ReturnType<typeof parseFields>['data']>;
type Context = Awaited<ReturnType<typeof getConditionPhotoContext>>;

/** The walk-around set (damage billing or pre-open QC); both flags off → WALKAROUND is untouched. */
const isWalkaroundSet = (input: Input): boolean => input.kind === 'WALKAROUND' && walkaroundSetEnabled();

const badWalkaround = (input: Input): boolean =>
  isWalkaroundSet(input) && (!isWalkaroundAngle(input.angle) || Boolean(input.markId));

/** A walk-around retake on an open leg re-stamps and replaces; any other known id is a replay. */
const isRetake = (input: Input, ctx: Context): boolean =>
  isWalkaroundSet(input) && ctx.voucherStatus === 'DRAFT' && !ctx.locked;

/** The early answer for an already-linked id, or null to go on and (re)store it. */
function existingAnswer(input: Input, ctx: Context): NextResponse | null {
  if (!ctx.existing) return null;
  if (ctx.existing.conditionId !== input.conditionId) return fail(409, 'Photo id already used', 'ID_CONFLICT');
  if (isRetake(input, ctx)) return null;
  console.warn('[mobile-photos] duplicate condition upload deduped', { clientPhotoId: input.id });
  return NextResponse.json({ success: true, data: ctx.existing.url }, { status: 200 });
}

function conditionErrorResponse(error: ConditionError): NextResponse {
  const res = fail(error.status, error.message, error.code);
  if (error.code === 'PENDING') res.headers.set('Retry-After', String(PENDING_RETRY_AFTER_S));
  return res;
}

export async function handleConditionPhoto({ form, file, mime, user }: ConditionUploadArgs): Promise<NextResponse> {
  if (!conditionEnabled() || !(await hasVehicleConditionSchema(await getReadPool()))) return fail(404, 'Not found');

  const limit = await checkRateLimit(`mobile-condition-photo:${user.id}`, CONDITION_PHOTO_RATE);
  if (!limit.allowed) {
    const res = fail(429, 'Too many photo uploads — try again shortly');
    res.headers.set('Retry-After', String(Math.max(1, Math.ceil(limit.resetIn / 1000))));
    return res;
  }

  const parsed = parseFields(form);
  if (!parsed.success || badWalkaround(parsed.data)) return fail(400, 'Invalid condition photo fields');
  const input = parsed.data;
  const badFile = fileProblem(file, mime);
  if (badFile) return badFile;

  try {
    const ctx = await getConditionPhotoContext(voucherCallerOf(user), input.conditionId, input.id);
    const early = existingAnswer(input, ctx);
    if (early) return early;
    if (ctx.voucherStatus !== 'DRAFT') return fail(409, 'Voucher is no longer a draft', 'NOT_DRAFT');
    if (ctx.locked) return fail(409, 'This section is locked because it has been signed', 'SECTION_LOCKED');

    const at = new Date(); // SERVER clock — never the client's.
    const gps = pickStampGps(parseFormGps(form.get('lat'), form.get('lng'), form.get('accuracyM')), ctx.gps);
    const stamp = await stampConditionPhoto(Buffer.from(await file.arrayBuffer()), {
      at, gps, plate: ctx.vehicleNumber, inspector: inspectorLabel(ctx.inspectorName ?? user.fullName, user.role),
    });
    const key = ctx.existing ? `${input.id}-r${at.getTime()}` : input.id;
    const stored = await storeBoth(input.conditionId, user.id, key, ctx.vehicleNumber, stamp);
    const linked = await linkConditionPhoto(voucherCallerOf(user), {
      photoId: input.id, conditionId: input.conditionId, markId: input.markId ?? null, kind: input.kind,
      angle: input.angle ?? null, url: stored.url, originalUrl: stored.originalUrl, takenAt: at.toISOString(),
      gpsLat: gps?.lat ?? null, gpsLng: gps?.lng ?? null,
    });
    return NextResponse.json(
      { success: true, data: stored.url },
      { status: linked.created ? 201 : 200 },
    );
  } catch (error) {
    if (error instanceof ConditionError) return conditionErrorResponse(error);
    if (error instanceof UnsupportedImageError) return fail(415, error.message, 'UNSUPPORTED_IMAGE');
    throw error;
  }
}
