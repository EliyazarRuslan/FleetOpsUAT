// "Vendor not set" queue (plan Task 4.7): workshop jobs released from the
// planner whose workshop text matched no active WORKSHOP vendor (release
// returned VENDOR_NOT_SET) — no vendor and no quotation yet. The CCE picks the
// vendor inline (PATCH /api/workshop/<id>/vendor), which releases the job.
import { getReadPool, sql } from '@/lib/db';
import { CLOSED_JOB_STATUSES } from './lifecycle.input';
import { hasVendorPortalSchema } from './schema';
import { iso, rows, trimmedOrNull } from './sqlRows';

export const VENDOR_NOT_SET_LIMIT = 100;

export interface VendorNotSetJob {
  workshopJobId: string;
  vehicleNumber: string | null;
  /** The CCR's free-text workshop name that did not match a vendor. */
  workshopName: string | null;
  checkedInAt: string | null;
}

// Closed statuses come from a constant list (never user input).
export const VENDOR_NOT_SET_SQL = `
  SELECT TOP (@limit) wj.id, COALESCE(v.vehicle_number, dj.vehicle_number) AS vehicle_number,
         wj.workshop_name, wj.checked_in_at
  FROM workshop_jobs wj
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_detailing_jobs dj ON dj.id = wj.job_id
  WHERE wj.vendor_id IS NULL
    AND wj.job_id IS NOT NULL
    AND wj.status NOT IN (${[...CLOSED_JOB_STATUSES].map((s) => `'${s}'`).join(', ')})
    AND NOT EXISTS (SELECT 1 FROM quotations q WHERE q.workshop_job_id = wj.id)
  ORDER BY wj.checked_in_at DESC
`;

export async function listVendorNotSet(): Promise<VendorNotSetJob[]> {
  const pool = await getReadPool();
  if (!(await hasVendorPortalSchema(pool))) return [];
  const result = await pool.request().input('limit', sql.Int, VENDOR_NOT_SET_LIMIT).query(VENDOR_NOT_SET_SQL);
  return rows(result).map((r) => ({
    workshopJobId: String(r.id),
    vehicleNumber: trimmedOrNull(r.vehicle_number),
    workshopName: trimmedOrNull(r.workshop_name),
    checkedInAt: iso(r.checked_in_at),
  }));
}
