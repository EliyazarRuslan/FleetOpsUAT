// The quotations INSERT shared by release (empty AWAITING_VENDOR ORIGINAL) and
// the vendor's SUPPLEMENTARY: one column list and one header binding, so the
// two inserts can never drift. Column set mirrors insertQuotation
// (src/server/workshopQuotations.ts): wo_num ≤30, vehicle_regno ≤20 chars;
// created_by = released_by = the releaser (nullable).
import { sql } from '@/lib/db';
import { generateQuotationRef } from '@/lib/vendorPortal/ref';
import { rows } from './sqlRows';

/** Order matters: every VALUES list below follows it position by position. */
export const QUOTATION_INSERT_COLUMNS = `
  quotation_ref, workshop_job_id, wo_num, vehicle_regno, customer_name,
  subtotal, tax_amount, total_amount, status, notes, created_by, created_at, updated_at,
  vendor_id, kind, revision, released_by, released_at, submitted_at
`;

interface QuotationHeaderSource {
  id: string;
  workOrderNumber: string | null;
  vehicleNumber: string | null;
  customerName: string | null;
}

/** Request with @ref, @jobId, @woNum, @regno, @customer, @vendorId, @releasedBy bound. */
export function quotationHeaderRequest(
  tx: sql.Transaction,
  job: QuotationHeaderSource,
  vendorId: string,
  releasedBy: number | null,
): sql.Request {
  return new sql.Request(tx)
    .input('ref', sql.VarChar(30), generateQuotationRef())
    .input('jobId', sql.NVarChar(100), job.id)
    .input('woNum', sql.VarChar(30), job.workOrderNumber ? job.workOrderNumber.slice(0, 30) : null)
    .input('regno', sql.VarChar(20), job.vehicleNumber ? job.vehicleNumber.slice(0, 20) : null)
    .input('customer', sql.NVarChar(200), job.customerName ? job.customerName.slice(0, 200) : null)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('releasedBy', sql.Int, releasedBy);
}

/** The id from an `OUTPUT INSERTED.id` result; throws `message` when there is none. */
export function insertedId(r: { recordset?: unknown }, message: string): number {
  const id = Number(rows(r)[0]?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error(message);
  return id;
}
