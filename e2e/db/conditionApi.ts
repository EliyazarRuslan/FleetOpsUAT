// Drives the REAL mobile route handlers (auth → zod → store → DB) in-process
// for the condition real-DB suite, as a minted mobile session would.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { NextRequest } from 'next/server';
import { getPool, sql } from '../../src/lib/db';
import * as list from '../../src/app/api/mobile/voucher-forms/route';
import * as one from '../../src/app/api/mobile/voucher-forms/[id]/route';
import * as conditions from '../../src/app/api/mobile/voucher-forms/[id]/conditions/route';
import * as conditionPut from '../../src/app/api/mobile/voucher-forms/[id]/conditions/[sectionKey]/route';
import * as sign from '../../src/app/api/mobile/voucher-forms/[id]/sign/route';
import * as photos from '../../src/app/api/mobile/photos/route';

export interface Res { status: number; body: Record<string, unknown> & { data?: unknown; code?: string } }

const BASE = 'http://localhost/api/mobile';

async function json(p: Promise<Response>): Promise<Res> {
  const res = await p;
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Res['body'] };
}

function req(token: string, method: string, url: string, body?: unknown): NextRequest {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body instanceof FormData) return new NextRequest(url, { method, headers, body });
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new NextRequest(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

const idParams = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

export async function createVoucher(token: string, plate: string, formData: Record<string, unknown> = {}): Promise<number> {
  const r = await json(list.POST(req(token, 'POST', `${BASE}/voucher-forms`, {
    voucherType: 'ccr-st-rental-commercial', vehicleNumber: plate, formData,
  })));
  if (r.status !== 201) throw new Error(`create voucher ${r.status} ${JSON.stringify(r.body)}`);
  return Number((r.body.data as { id: number }).id);
}

export const getVoucher = (token: string, id: number) =>
  json(one.GET(req(token, 'GET', `${BASE}/voucher-forms/${id}`), idParams(id)));

export const patchVoucher = (token: string, id: number, formData: Record<string, unknown>, mode?: 'strict' | 'autosave') =>
  json(one.PATCH(req(token, 'PATCH', `${BASE}/voucher-forms/${id}`, { formData, ...(mode ? { mode } : {}) }), idParams(id)));

export const getConditions = (token: string, id: number) =>
  json(conditions.GET(req(token, 'GET', `${BASE}/voucher-forms/${id}/conditions`), idParams(id)));

export interface MarkBody {
  id: string; view: 'TOP' | 'FRONT' | 'REAR' | 'LEFT' | 'RIGHT' | 'INTERIOR'; x: number; y: number;
  damageType: 'SCRATCH' | 'DENT' | 'CRACK' | 'CHIP' | 'STAIN' | 'TEAR' | 'MISSING' | 'OTHER';
  severity: 'MINOR' | 'MAJOR'; status: 'NEW' | 'PRE_EXISTING' | 'RESOLVED'; note?: string; baselineMarkId?: string | null;
}

export const mark = (over: Partial<MarkBody> = {}): MarkBody => ({
  id: randomUUID(), view: 'LEFT', x: 0.4, y: 0.5, damageType: 'SCRATCH', severity: 'MINOR', status: 'NEW', note: 'E2E', ...over,
});

export const conditionBody = (id: string, marks: MarkBody[], over: Record<string, unknown> = {}) => ({
  id, odometerKm: 12_000, energy: 'FUEL', fuelEighths: 6, batteryPct: null, remarks: 'E2E condition',
  gps: { status: 'DENIED' }, capturedAt: new Date().toISOString(), marks, ...over,
});

export const putCondition = (token: string, id: number, section: string, body: unknown) =>
  json(conditionPut.PUT(
    req(token, 'PUT', `${BASE}/voucher-forms/${id}/conditions/${section}`, body),
    { params: Promise.resolve({ id: String(id), sectionKey: section }) },
  ));

let pngBytes: Buffer | null = null;
let jpegBytes: Buffer | null = null;
const png = async () => (pngBytes ??= await sharp({ create: { width: 120, height: 40, channels: 3, background: '#ffffff' } }).png().toBuffer());
export const jpeg = async () =>
  (jpegBytes ??= await sharp({ create: { width: 640, height: 480, channels: 3, background: '#7a8899' } }).jpeg().toBuffer());

function upload(fields: Record<string, string>, bytes: Buffer, name: string, type: string): FormData {
  const form = new FormData();
  form.append('photo', new File([new Uint8Array(bytes)], name, { type }));
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
}

/** Bare upload of a signature PNG (what the pad does) — returns its clientPhotoId. */
export async function uploadSignature(token: string): Promise<string> {
  const clientPhotoId = `sig-${randomUUID()}`;
  const r = await json(photos.POST(req(token, 'POST', `${BASE}/photos`, upload({ clientPhotoId }, await png(), 's.png', 'image/png'))));
  if (r.status !== 201) throw new Error(`signature upload ${r.status} ${JSON.stringify(r.body)}`);
  return clientPhotoId;
}

export const signSlot = (token: string, id: number, slotKey: string, signatureClientPhotoId: string, clientSignatureId?: string) =>
  json(sign.POST(req(token, 'POST', `${BASE}/voucher-forms/${id}/sign`, {
    slotKey, name: 'E2E Signer', signatureClientPhotoId, ...(clientSignatureId ? { clientSignatureId } : {}),
  }), idParams(id)));

export const uploadConditionPhoto = async (token: string, conditionId: string, photoId: string, markId?: string) =>
  json(photos.POST(req(token, 'POST', `${BASE}/photos`, upload({
    category: 'vehicle-condition', clientPhotoId: photoId, conditionId, kind: markId ? 'MARK' : 'WALKAROUND',
    ...(markId ? { markId } : {}),
  }, await jpeg(), 'p.jpg', 'image/jpeg'))));

// ── DB probes ────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
async function q(text: string, bind: (r: sql.Request) => sql.Request): Promise<Row[]> {
  return ((await bind((await getPool()).request()).query(text)).recordset ?? []) as Row[];
}

export async function conditionRows(voucherId: number, section: string) {
  return q('SELECT id, locked_at FROM fc_vehicle_conditions WHERE voucher_id = @v AND section_key = @s',
    (r) => r.input('v', sql.Int, voucherId).input('s', sql.NVarChar(60), section));
}

export async function markIds(conditionId: string): Promise<string[]> {
  const rs = await q('SELECT id FROM fc_vehicle_condition_marks WHERE condition_id = @c ORDER BY id',
    (r) => r.input('c', sql.NVarChar(100), conditionId));
  return rs.map((x) => String(x.id));
}

export async function photoRows(conditionId: string) {
  return q('SELECT id, mark_id, url FROM fc_vehicle_condition_photos WHERE condition_id = @c',
    (r) => r.input('c', sql.NVarChar(100), conditionId));
}

export async function voucherRow(id: number): Promise<{ formData: Record<string, unknown>; signatures: { slotKey: string; clientSignatureId?: string }[]; locks: Record<string, string> }> {
  const [r] = await q('SELECT form_data, signatures, section_locks FROM fc_vehicle_voucher_forms WHERE id = @id',
    (x) => x.input('id', sql.Int, id));
  return {
    formData: JSON.parse(String(r.form_data ?? '{}')),
    signatures: JSON.parse(String(r.signatures ?? '[]')),
    locks: r.section_locks ? JSON.parse(String(r.section_locks)) : {},
  };
}
