/**
 * Which Open voucher a Close follows (rental voucher split, 2026-12-10).
 *
 * Candidates are the plate's live Open-leg and old two-section rental vouchers.
 * One already closed (referenced by a live Close's `details.openVoucherNo`, or a
 * two-section voucher whose close part is signed / carries `close.closedOn`) is
 * skipped; the newest of the rest wins.
 */
import { getReadPool } from '@/lib/db';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import {
  OPEN_VOUCHER_FIELD_KEY,
  RENTAL_LEG_TYPE_IDS,
  isTwoSectionRentalType,
  rentalLegOf,
  rentalTermOf,
  type RentalTerm,
} from '@/lib/vehicleVouchers/rentalLegs';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { voucherNoFromId } from '@/lib/vehicleVouchers/types';
import { parseSectionLocks } from '@/server/vehicleCondition/store.write';
import { parseFormData, parseSignatures, type VoucherRow } from '@/server/vehicleVoucherForms/voucherRows';

export type OpenLink =
  | { kind: 'none' }
  | { kind: 'unsigned'; voucherId: number; voucherNo: string }
  | { kind: 'signed'; voucherId: number; voucherNo: string; term: RentalTerm; twoSection: boolean };

const CANDIDATE_LIMIT = 20;
const CLOSE_LIMIT = 200;
const DETAILS_OPEN_REF_KEY = `details.${OPEN_VOUCHER_FIELD_KEY}`;

const TWO_SECTION_TYPE_IDS = twoSectionIds();
const OPEN_LEG_TYPE_IDS = RENTAL_LEG_TYPE_IDS.filter((id) => rentalLegOf(id) === 'open');
const CLOSE_LEG_TYPE_IDS = RENTAL_LEG_TYPE_IDS.filter((id) => rentalLegOf(id) === 'close');

function twoSectionIds(): string[] {
  return RENTAL_LEG_TYPE_IDS.map((id) => id.replace(/-(open|close)-/, '-')).filter((id, i, all) => all.indexOf(id) === i);
}

/**
 * The shared plate shape (no spaces or hyphens, upper case) — the same shape
 * {@link PLATE_SQL} gives the stored plates it compares against.
 */
export function normalisePlate(raw: string): string {
  return normalizeVehiclePlate(raw);
}

/** A stored plate in the {@link normalisePlate} shape. */
const PLATE_SQL = "UPPER(REPLACE(REPLACE(vehicle_number, ' ', ''), '-', ''))";

function placeholders(prefix: string, ids: readonly string[]): { list: string; params: [string, string][] } {
  const params = ids.map((id, i): [string, string] => [`${prefix}${i}`, id]);
  return { list: params.map(([name]) => `@${name}`).join(', '), params };
}

type Request = { input(name: string, value: unknown): Request; query(text: string): Promise<{ recordset: unknown[] }> };

async function selectRows(request: Request, sqlText: string): Promise<VoucherRow[]> {
  const result = await request.query(sqlText);
  return result.recordset as VoucherRow[];
}

function isSignedOpen(row: VoucherRow): boolean {
  const template = findVoucherTemplate(row.voucher_type);
  const signatures = parseSignatures(row.signatures);
  const completed = template ? completedSignatureSections(template, signatures) : [];
  if (isTwoSectionRentalType(row.voucher_type)) {
    return completed.includes('open') || Object.hasOwn(parseSectionLocks(row.section_locks), 'open');
  }
  return row.status === 'SIGNED' || completed.includes('open');
}

function isTwoSectionClosed(row: VoucherRow): boolean {
  const template = findVoucherTemplate(row.voucher_type);
  const completed = template ? completedSignatureSections(template, parseSignatures(row.signatures)) : [];
  if (completed.includes('close') || Object.hasOwn(parseSectionLocks(row.section_locks), 'close')) return true;
  const closedOn = parseFormData(row.form_data)['close.closedOn'];
  return closedOn !== undefined && closedOn !== null && String(closedOn).trim() !== '';
}

export async function findOpenForClose(plate: string, opts: { excludeVoucherId?: number } = {}): Promise<OpenLink> {
  const normalised = normalisePlate(plate);
  if (normalised === '') return { kind: 'none' };
  const pool = await getReadPool();
  const exclude = opts.excludeVoucherId ?? -1;

  const candidateTypes = placeholders('ct', [...OPEN_LEG_TYPE_IDS, ...TWO_SECTION_TYPE_IDS]);
  const candidateRequest = candidateTypes.params.reduce<Request>(
    (req, [name, value]) => req.input(name, value),
    pool.request().input('plate', normalised).input('exclude', exclude) as unknown as Request,
  );
  const candidates = await selectRows(
    candidateRequest,
    `SELECT TOP ${CANDIDATE_LIMIT} * FROM fc_vehicle_voucher_forms
     WHERE ${PLATE_SQL} = @plate
       AND status IN ('DRAFT', 'SIGNED') AND id <> @exclude
       AND voucher_type IN (${candidateTypes.list})
     ORDER BY id DESC`,
  );
  if (candidates.length === 0) return { kind: 'none' };

  const closeTypes = placeholders('cl', CLOSE_LEG_TYPE_IDS);
  const closeRequest = closeTypes.params.reduce<Request>(
    (req, [name, value]) => req.input(name, value),
    pool.request().input('plate', normalised).input('exclude', exclude) as unknown as Request,
  );
  const closes = await selectRows(
    closeRequest,
    `SELECT TOP ${CLOSE_LIMIT} id, form_data FROM fc_vehicle_voucher_forms
     WHERE ${PLATE_SQL} = @plate
       AND status IN ('DRAFT', 'SIGNED') AND id <> @exclude
       AND voucher_type IN (${closeTypes.list})
     ORDER BY id DESC`,
  );
  const referenced = new Set(
    closes.map((row) => parseFormData(row.form_data)[DETAILS_OPEN_REF_KEY]).filter((v): v is string => typeof v === 'string'),
  );

  const open = candidates.find((row) =>
    isTwoSectionRentalType(row.voucher_type) ? !isTwoSectionClosed(row) : !referenced.has(voucherNoFromId(row.id)),
  );
  if (!open) return { kind: 'none' };

  const voucherNo = voucherNoFromId(open.id);
  if (!isSignedOpen(open)) return { kind: 'unsigned', voucherId: open.id, voucherNo };
  const term = rentalTermOf(open.voucher_type);
  if (!term) {
    console.error('[open-link] Open voucher with no rental term:', open.voucher_type);
    return { kind: 'none' };
  }
  return { kind: 'signed', voucherId: open.id, voucherNo, term, twoSection: isTwoSectionRentalType(open.voucher_type) };
}
