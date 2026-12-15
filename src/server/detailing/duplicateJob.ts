// "Duplicate" on a rental-section job (2026-09-30): create a sibling job for
// the same vehicle and customer in another rental lane — e.g. the same
// vehicle needs both an Open Rental and a Close Rental — without the CCE
// retyping it. The server copies from the source row (never from the
// client), so only these customer / vehicle facts carry over; replacement,
// visit assignments, photos, status and the job ref do not.
import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';
import { RENTAL_GROUP_SLOTS, rentalStateOf } from '@/lib/rentalState';

type Pool = Pick<ConnectionPool, 'request'>;

/** Create-body field → source column copied into the duplicate. */
export const DUPLICATE_COPY_COLUMNS = {
  vehicleNumber: 'vehicle_number',
  vehicleModel: 'vehicle_model',
  agreementNo: 'agreement_no',
  agreementStatus: 'agreement_status',
  agreementSource: 'agreement_source',
  agreementCheckedAt: 'agreement_checked_at',
  username: 'username',
  contactNumber: 'contact_number',
  company: 'company',
  address: 'address',
  jobScope: 'job_scope',
  jobType: 'job_type',
  jobPic: 'job_pic',
  userEmail: 'user_email',
  remarks: 'remarks',
} as const;

export interface DuplicateSource {
  fields: Record<string, string>;
  jobDate: string;
  /** The source's rental lane (legacy RETURNS resolved by plate), or null. */
  lane: string | null;
  ref: string | null;
}

/** True when `target` is a rental lane other than the source's own. */
export function isDuplicateTarget(target: string, sourceLane: string | null): boolean {
  return (RENTAL_GROUP_SLOTS as readonly string[]).includes(target) && target !== sourceLane;
}

/** A duplicate never lands in the past: the later of the source date and today. */
export function duplicateDate(sourceDate: string, todayIso: string): string {
  return sourceDate && sourceDate > todayIso ? sourceDate : todayIso;
}

export async function loadDuplicateSource(pool: Pool, id: string, withAgreement: boolean): Promise<DuplicateSource | null> {
  const entries = Object.entries(DUPLICATE_COPY_COLUMNS).filter(([, col]) => withAgreement || !col.startsWith('agreement_'));
  const cols = entries.map(([, col]) => col).join(', ');
  const res = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .query<Record<string, unknown>>(`
      SELECT ${cols}, time_slot, replacement_vehicle, detail_id,
             CONVERT(varchar(10), job_date, 23) AS job_date_iso
      FROM fc_detailing_jobs WHERE id = @id
    `);
  const row = res.recordset[0];
  if (!row) return null;
  const fields: Record<string, string> = {};
  for (const [key, col] of entries) {
    const v = row[col];
    if (v != null && String(v).trim() !== '') fields[key] = v instanceof Date ? v.toISOString() : String(v);
  }
  return {
    fields,
    jobDate: String(row.job_date_iso ?? ''),
    lane: rentalStateOf({
      timeSlot: row.time_slot as string | null,
      replacementVehicle: row.replacement_vehicle as string | null,
    }),
    ref: ((row.detail_id as string | null) ?? '').trim() || null,
  };
}
