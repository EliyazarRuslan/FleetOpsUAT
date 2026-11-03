// Vehicle checks detail (spec §6.10) — staff read behind the vehicle-checks
// RBAC gate. Fixed reads, no per-mark / per-photo queries: condition +
// marks + photos (readConditionDetail), its baseline (same reader), and the
// voucher row. Photo originals are never exposed by path — only as a link to
// the staff original route; signatures carry names and times, never images.
import { getReadPool, sql } from '@/lib/db';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import { rows, iso, strOrNull } from '@/server/vendorPortal/sqlRows';
import { isSafePhotoUrl } from '@/server/vehicleHistory/util';
import { VOUCHER_PDF_URL } from '@/server/vehicleVoucherForms/sendCopy';
import { baselineView, compareWith, type BaselineView } from './api';
import { readConditionDetail, type ConditionDto, type ConditionMarkDto } from './rows';
import { hasVehicleConditionSchema } from './schema';

export interface StaffPhoto {
  id: string;
  markId: string | null;
  kind: string;
  angle: string | null;
  /** Stamped photo (server-stamped copy; the public media route serves it). */
  url: string;
  /** Staff-only download of the unstamped original, when one was stored. */
  originalHref: string | null;
  takenAt: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
}

export interface SignatureSummary {
  slotKey: string;
  name: string;
  signedAt: string | null;
}

export interface VehicleCheckDetail {
  condition: Omit<ConditionDto, 'marks' | 'inspectorMobileUserId'>;
  marks: ConditionMarkDto[];
  photos: StaffPhoto[];
  readings: Pick<ConditionDto, 'odometerKm' | 'energy' | 'fuelEighths' | 'batteryPct'>;
  baseline: BaselineView | null;
  compare: CompareResult;
  voucher: {
    id: number;
    voucherNo: string;
    voucherType: string;
    status: string;
    signatures: SignatureSummary[];
    pdfUrl: string | null;
    sentAt: string | null;
    /** Comma list of the customer-copy recipients. */
    sentTo: string | null;
  } | null;
}

/** Names + times only — the signature image url is dropped. */
export function parseSignatures(raw: unknown): SignatureSummary[] {
  let list: unknown;
  try {
    list = JSON.parse(String(raw ?? '[]'));
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown) => {
    const s = item as { slotKey?: unknown; name?: unknown; signedAt?: unknown } | null;
    if (!s || typeof s.slotKey !== 'string') return [];
    return [{ slotKey: s.slotKey, name: typeof s.name === 'string' ? s.name : '', signedAt: iso(s.signedAt) }];
  });
}

async function readVoucher(pool: { request: () => sql.Request }, voucherId: number): Promise<VehicleCheckDetail['voucher']> {
  const r = rows(await pool.request().input('id', sql.Int, voucherId).query(
    `SELECT id, voucher_type, status, signatures, pdf_url, sent_at, sent_to FROM fc_vehicle_voucher_forms WHERE id = @id`,
  ))[0];
  if (!r) return null;
  const id = Number(r.id);
  const pdf = strOrNull(r.pdf_url);
  const match = pdf ? VOUCHER_PDF_URL.exec(pdf) : null;
  return {
    id,
    voucherNo: `VF-${String(id).padStart(6, '0')}`,
    voucherType: String(r.voucher_type ?? ''),
    status: String(r.status ?? ''),
    signatures: parseSignatures(r.signatures),
    pdfUrl: match && Number(match[1]) === id ? pdf : null,
    sentAt: iso(r.sent_at),
    sentTo: strOrNull(r.sent_to),
  };
}

export async function getVehicleCheckDetail(conditionId: string): Promise<VehicleCheckDetail | null> {
  const pool = await getReadPool();
  if (!(await hasVehicleConditionSchema(pool))) return null;
  const exec = () => pool.request();
  const detail = await readConditionDetail(exec, conditionId);
  if (!detail) return null;
  const [baseline, voucher] = await Promise.all([
    detail.baselineConditionId ? readConditionDetail(exec, detail.baselineConditionId) : Promise.resolve(null),
    readVoucher(pool, detail.voucherId),
  ]);
  const { marks, photos, ...rest } = detail;
  // The inspector's mobile user id is internal; the name is shown instead.
  const condition = Object.fromEntries(
    Object.entries(rest).filter(([k]) => k !== 'inspectorMobileUserId'),
  ) as VehicleCheckDetail['condition'];
  const baselineNoResolved = baseline ? { ...baseline, marks: baseline.marks.filter((m) => m.status !== 'RESOLVED') } : null;
  return {
    condition,
    marks,
    photos: photos.flatMap((p) => (isSafePhotoUrl(p.url)
      ? [{
        id: p.id, markId: p.markId, kind: p.kind, angle: p.angle, url: p.url,
        originalHref: p.originalUrl ? `/api/vehicle-checks/photos/${encodeURIComponent(p.id)}/original` : null,
        takenAt: p.takenAt, gpsLat: p.gpsLat, gpsLng: p.gpsLng,
      }]
      : [])),
    readings: { odometerKm: detail.odometerKm, energy: detail.energy, fuelEighths: detail.fuelEighths, batteryPct: detail.batteryPct },
    baseline: baselineNoResolved ? baselineView(baselineNoResolved) : null,
    compare: compareWith(baselineNoResolved, detail),
    voucher,
  };
}
