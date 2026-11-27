/** Chauffeur jobs (fc_chauffeur_jobs) — shared server pieces: the field
 *  schema, row → wire mapping, and the editable-job check. */
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';
import { GUEST_NAME_MAX, GUEST_PHONE_RE, JOB_TYPES, OPTION_NAME_MAX, PICKUP_TIME_RE } from '@/lib/limousineTrip';
import { CHAUFFEUR_LOCATION_MAX, CHAUFFEUR_NOTES_MAX, chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';

/** Pre-v2 allowlist for chauffeur-job writes (the Limousine job writers). */
export const CHAUFFEUR_WRITE_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'customer_service', 'rental_officer'];
export const MISSING_CHAUFFEUR_TABLES = 'Chauffeur jobs are not set up yet — run scripts/add-chauffeur-jobs-tables.ts';

const oneLine = (max: number, label: string) => z.string().trim().max(max).regex(/^[^\r\n]*$/, `${label} must be one line`).default('');

/** Create / edit body. Times are HH:MM; an end at or before the start is the next day.
 *  The account is required (as on a Limousine job); the customer is optional. */
export const chauffeurJobSchema = z.object({
  // Must be an existing Limousine account (checked by resolveChauffeurAccount);
  // its display name is taken from the account, not from the request.
  accountId: z.string({ message: 'Select an existing account' }).trim().uuid('Select an existing account'),
  customerName: oneLine(GUEST_NAME_MAX, 'Customer name'),
  customerPhone: z.string().transform((v) => v.replace(/[\s-]/g, ''))
    .refine((v) => v === '' || GUEST_PHONE_RE.test(v), 'Customer phone must contain 7 to 20 digits').default(''),
  jobDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Job date must be YYYY-MM-DD'),
  startTime: z.string().regex(PICKUP_TIME_RE, 'Start time must be HH:MM'),
  endTime: z.string().regex(PICKUP_TIME_RE, 'End time must be HH:MM'),
  // In-House: our driver. Farm-Out (OUTSOURCE): a subcon — the driver is not kept.
  jobType: z.enum(JOB_TYPES).default('IN_HOUSE'),
  driverName: oneLine(OPTION_NAME_MAX, 'Driver'),
  subconId: z.union([z.string().uuid('Select an existing subcon'), z.literal('')]).default(''),
  location: oneLine(CHAUFFEUR_LOCATION_MAX, 'Location'),
  enteringMalaysia: z.boolean().default(false),
  notes: z.string().trim().max(CHAUFFEUR_NOTES_MAX).default(''),
}).refine((b) => b.endTime !== b.startTime, { message: 'Start and end time cannot be the same' });

export type ChauffeurRow = {
  id: string; job_code: string; account_id: string | null; account_name: string | null; customer_name: string | null; customer_phone: string | null;
  job_date: string; start_time: string; end_time: string; driver_name: string | null;
  job_type: string | null; subcon_id: string | null; subcon_name: string | null;
  location: string | null; entering_malaysia: boolean; notes: string | null; status: string; created_at: Date; cancellation_percent: number | null;
};

/** Columns, with job_date as 'YYYY-MM-DD' text (a JS Date of it would be local midnight). */
export const CHAUFFEUR_COLUMNS = `id, job_code, account_id, account_name, customer_name, customer_phone,
  CONVERT(varchar(10), job_date, 23) AS job_date, start_time, end_time, driver_name,
  job_type, CAST(subcon_id AS VARCHAR(36)) AS subcon_id, subcon_name, location,
  entering_malaysia, notes, status, created_at, cancellation_percent`;

export const toChauffeurJob = (r: ChauffeurRow): ChauffeurJob => ({
  id: r.id, jobCode: r.job_code, accountId: r.account_id ?? '', accountName: r.account_name ?? '',
  customerName: r.customer_name ?? '', customerPhone: r.customer_phone ?? '',
  jobDate: r.job_date, startTime: r.start_time, endTime: r.end_time,
  jobType: r.job_type === 'OUTSOURCE' ? 'OUTSOURCE' : 'IN_HOUSE',
  driverName: r.driver_name ?? '', subconId: (r.subcon_id ?? '').toLowerCase(), subconName: r.subcon_name ?? '', location: r.location ?? '', enteringMalaysia: Boolean(r.entering_malaysia),
  notes: r.notes ?? '', status: r.status, createdAt: new Date(r.created_at).toISOString(),
});

/** Resolve the linked account code, or null when the Limousine account is missing. */
export async function resolveChauffeurAccount(pool: sql.ConnectionPool, accountId: string): Promise<string | null> {
  const r = await pool.request().input('id', sql.UniqueIdentifier, accountId)
    .query<{ account_code: string | null; first_name: string; last_name: string; company_name: string }>('SELECT account_code, first_name, last_name, company_name FROM dbo.Limousine WHERE id = @id');
  const a = r.recordset[0];
  if (!a) return null;
  if (a.account_code) return a.account_code;
  const person = `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim();
  return a.company_name ? `${person} (${a.company_name})` : person;
}
/** The Farm-Out subcon's name, or null when it is not on the list. */
export async function resolveChauffeurSubcon(pool: sql.ConnectionPool, subconId: string): Promise<string | null> {
  const r = await pool.request().input('id', sql.UniqueIdentifier, subconId).query<{ name: string }>('SELECT name FROM dbo.fc_limousine_subcons WHERE id = @id');
  return r.recordset[0]?.name ?? null;
}
export const SUBCON_NOT_FOUND = 'That subcon is not on the list — pick one from Sub-Con.';

/** The subcon name for a body (null = not found); '' when none applies (In-House / not picked). */
export async function chauffeurSubconName(pool: sql.ConnectionPool, d: z.infer<typeof chauffeurJobSchema>): Promise<string | null> {
  return d.jobType === 'OUTSOURCE' && d.subconId ? resolveChauffeurSubcon(pool, d.subconId) : '';
}

export const ACCOUNT_NOT_FOUND = 'That account is not on record — select an existing synced account or contact an administrator.';

/** Binds the editable fields of a parsed body (create + edit share them). */
export function bindChauffeurFields(req: sql.Request, d: z.infer<typeof chauffeurJobSchema>, accountName: string, subconName: string): sql.Request {
  const farmOut = d.jobType === 'OUTSOURCE';
  return req
    .input('job_type', sql.NVarChar(20), d.jobType)
    .input('subcon_id', sql.UniqueIdentifier, farmOut && d.subconId ? d.subconId : null)
    .input('subcon_name', sql.NVarChar(200), farmOut && subconName ? subconName : null)
    .input('account_id', sql.NVarChar(50), d.accountId)
    .input('account_name', sql.NVarChar(200), accountName)
    .input('customer_name', sql.NVarChar(200), d.customerName || null)
    .input('customer_phone', sql.NVarChar(30), d.customerPhone || null)
    .input('job_date', sql.VarChar(10), d.jobDate)
    .input('start_time', sql.Char(5), d.startTime)
    .input('end_time', sql.Char(5), d.endTime)
    .input('driver_name', sql.NVarChar(200), farmOut ? null : d.driverName || null)
    .input('location', sql.NVarChar(300), d.location || null)
    .input('entering_malaysia', sql.Bit, d.enteringMalaysia)
    .input('notes', sql.NVarChar(2000), d.notes || null);
}

/** The job, if it can be changed: not Completed (by status or the 24h rule),
 *  unless `allowCompleted` — Edit Details may change a Completed job, which stays
 *  Completed; Unassign / Delete may not. */
export async function loadEditableChauffeurJob(id: string, { allowCompleted = false }: { allowCompleted?: boolean } = {}) {
  if (!z.string().uuid().safeParse(id).success) return { error: 'Job not found', status: 404 } as const;
  const pool = await getPool();
  const found = await pool.request().input('id', sql.UniqueIdentifier, id).query<ChauffeurRow>(`SELECT ${CHAUFFEUR_COLUMNS} FROM dbo.fc_chauffeur_jobs WHERE id = @id`);
  const row = found.recordset[0];
  if (!row) return { error: 'Job not found', status: 404 } as const;
  const job = toChauffeurJob(row);
  const completed = chauffeurJobStatus(job) === 'COMPLETED';
  if (completed && !allowCompleted) return { error: 'This chauffeur job has completed and can no longer be changed here', status: 409 } as const;
  return { pool, job, completed } as const;
}
