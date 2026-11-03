// Staff read of one vendor quotation for documents (PDF / customer email):
// header, vehicle, customer, vendor, job ref and staff pricing in a single
// read-pool round-trip (two result sets). Staff-only — carries markup.
import { getReadPool, sql } from '@/lib/db';
import { buildStaffPricing, toStaffItemDto, toVendorTotals, type StaffPricingDto } from '@/lib/vendorPortal/staffDto';
import { iso, num, strOrNull, type Row } from './sqlRows';

export interface StaffQuotation {
  id: number;
  ref: string;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  status: string;
  revision: number;
  /** Vendor submission time (falls back to creation). */
  issuedAt: string | null;
  vendorId: string | null;
  vendorName: string | null;
  plate: string | null;
  model: string | null;
  customerName: string | null;
  jobRef: string | null;
  pricing: StaffPricingDto;
}

export const STAFF_QUOTATION_SQL = `
  SET NOCOUNT ON;
  SELECT q.id, q.quotation_ref, q.kind, q.status, q.revision, q.subtotal, q.tax_amount, q.total_amount,
         q.vendor_id, COALESCE(q.submitted_at, q.created_at) AS issued_at,
         COALESCE(NULLIF(LTRIM(RTRIM(q.vehicle_regno)), ''), v.vehicle_number, dj.vehicle_number) AS vehicle_number,
         COALESCE(v.model, dj.vehicle_model) AS vehicle_model,
         COALESCE(NULLIF(LTRIM(RTRIM(q.customer_name)), ''), dj.company) AS customer_name,
         vd.name AS vendor_name, rt.job_ref
  FROM quotations q
  LEFT JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_detailing_jobs dj ON dj.id = wj.job_id
  LEFT JOIN fc_vendors vd ON vd.id = q.vendor_id
  OUTER APPLY (
    SELECT TOP 1 t.job_ref FROM fc_runner_tokens t
    WHERE t.job_id = wj.job_id AND t.job_ref IS NOT NULL
    ORDER BY t.created_at DESC
  ) rt
  WHERE q.id = @id;

  SELECT id, item_type, description, quantity, unit_price, total_price,
         markup_factor, customer_unit_price, customer_total, sort_order
  FROM quotation_items
  WHERE quotation_id = @id
  ORDER BY sort_order ASC, id ASC;
`;

const trimmed = (v: unknown): string | null => strOrNull(v)?.trim() ?? null;

export function toStaffQuotation(header: Row | undefined, items: readonly Row[]): StaffQuotation | null {
  if (!header) return null;
  return {
    id: num(header.id),
    ref: String(header.quotation_ref ?? header.id ?? ''),
    kind: String(header.kind ?? '').toUpperCase() === 'SUPPLEMENTARY' ? 'SUPPLEMENTARY' : 'ORIGINAL',
    status: String(header.status ?? '').toUpperCase(),
    revision: num(header.revision),
    issuedAt: iso(header.issued_at),
    vendorId: trimmed(header.vendor_id),
    vendorName: trimmed(header.vendor_name),
    plate: trimmed(header.vehicle_number),
    model: trimmed(header.vehicle_model),
    customerName: trimmed(header.customer_name),
    jobRef: trimmed(header.job_ref),
    pricing: buildStaffPricing(items.map(toStaffItemDto), toVendorTotals(header)),
  };
}

export async function getStaffQuotation(quotationId: number): Promise<StaffQuotation | null> {
  const pool = await getReadPool();
  const result = await pool.request().input('id', sql.Int, quotationId).query(STAFF_QUOTATION_SQL);
  const sets = (result.recordsets as unknown as Row[][] | undefined) ?? [];
  return toStaffQuotation(sets[0]?.[0], sets[1] ?? []);
}
