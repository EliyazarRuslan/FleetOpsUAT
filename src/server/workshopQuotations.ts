/**
 * Data access for workshop quotations.
 *
 * The `quotations` / `quotation_items` tables are not modelled in Prisma, so
 * all access goes through parameterized raw SQL on the write pool.
 */
import { getPool, getReadPool, sql } from '@/lib/db';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';

export interface QuotationItemDto {
  id: number;
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  sortOrder: number;
}

export interface QuotationDto {
  id: number;
  quotationRef: string;
  workshopJobId: string | null;
  woNum: string | null;
  vehicleRegno: string | null;
  customerName: string | null;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  status: string;
  /** Vendor-portal revision; null when that schema is absent (unmigrated DB). */
  revision: number | null;
  approvedBy: number | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  rejectedBy: number | null;
  /** Specific user this quotation is routed to (null = any approver-pool member). */
  assignedApprover: number | null;
  validUntil: string | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  items: QuotationItemDto[];
}

export interface NewQuotationItem {
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface NewQuotation {
  quotationRef: string;
  workshopJobId: string;
  woNum: string | null;
  vehicleRegno: string | null;
  customerName: string | null;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  validUntil: string | null;
  notes: string | null;
  createdBy: number;
  assignedApprover: number | null;
  items: NewQuotationItem[];
}

/**
 * Approval permission: super_admin always; quotation routed to a specific
 * approver → only that user; otherwise any member of the approver pool; if
 * the pool is empty, fall back to the legacy role check (handled by caller).
 * Returns 'LEGACY' when the caller should apply its own role rule.
 */
export async function canDecideQuotation(
  userId: number,
  roles: string[],
  assignedApprover: number | null,
): Promise<boolean | 'LEGACY'> {
  if (roles.includes('super_admin')) return true;
  if (assignedApprover != null) return assignedApprover === userId;
  const pool = await getReadPool();
  const members = await pool.request().query('SELECT user_id FROM fc_quotation_approvers');
  if (members.recordset.length === 0) return 'LEGACY';
  return members.recordset.some((r) => r.user_id === userId);
}

const QUOTATION_COLUMNS = `
  q.id, q.quotation_ref, q.workshop_job_id, q.wo_num, q.vehicle_regno,
  q.customer_name, q.subtotal, q.tax_amount, q.total_amount, q.status,
  q.approved_by, q.approved_at, q.rejection_reason, q.rejected_by, q.assigned_approver, q.valid_until,
  q.notes, q.created_by, q.created_at, q.updated_at
`;

/** QUOTATION_COLUMNS plus `revision` — the column only exists once the vendor-portal schema ran. */
async function quotationColumns(pool: Awaited<ReturnType<typeof getPool>>): Promise<string> {
  const revision = (await hasVendorPortalSchema(pool)) ? 'q.revision' : 'CAST(NULL AS INT) AS revision';
  return `${QUOTATION_COLUMNS}, ${revision}`;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function isoOrNull(value: any): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

function mapItem(row: any): QuotationItemDto {
  return {
    id: row.id,
    itemType: row.item_type,
    description: row.description,
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    totalPrice: Number(row.total_price),
    sortOrder: row.sort_order,
  };
}

function mapQuotation(row: any, items: QuotationItemDto[]): QuotationDto {
  return {
    id: row.id,
    quotationRef: row.quotation_ref,
    workshopJobId: row.workshop_job_id ?? null,
    woNum: row.wo_num ?? null,
    vehicleRegno: row.vehicle_regno ?? null,
    customerName: row.customer_name ?? null,
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    totalAmount: Number(row.total_amount),
    status: row.status,
    revision: row.revision == null ? null : Number(row.revision),
    approvedBy: row.approved_by ?? null,
    approvedAt: isoOrNull(row.approved_at),
    rejectionReason: row.rejection_reason ?? null,
    rejectedBy: row.rejected_by ?? null,
    assignedApprover: row.assigned_approver ?? null,
    validUntil: row.valid_until instanceof Date ? row.valid_until.toISOString().slice(0, 10) : null,
    notes: row.notes ?? null,
    createdBy: row.created_by ?? null,
    createdAt: isoOrNull(row.created_at),
    updatedAt: isoOrNull(row.updated_at),
    items,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** All quotations (with items) for a workshop job, newest first. */
export async function listQuotationsForJob(workshopJobId: string): Promise<QuotationDto[]> {
  const pool = await getPool();
  const columns = await quotationColumns(pool);

  const quotations = await pool
    .request()
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .query(`
      SELECT ${columns}
      FROM quotations q
      WHERE q.workshop_job_id = @jobId
      ORDER BY q.created_at DESC, q.id DESC
    `);
  if (quotations.recordset.length === 0) return [];

  const items = await pool
    .request()
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .query(`
      SELECT qi.id, qi.quotation_id, qi.item_type, qi.description,
             qi.quantity, qi.unit_price, qi.total_price, qi.sort_order
      FROM quotation_items qi
      INNER JOIN quotations q ON q.id = qi.quotation_id
      WHERE q.workshop_job_id = @jobId
      ORDER BY qi.sort_order ASC, qi.id ASC
    `);

  const itemsByQuotation = new Map<number, QuotationItemDto[]>();
  for (const row of items.recordset) {
    const list = itemsByQuotation.get(row.quotation_id) ?? [];
    itemsByQuotation.set(row.quotation_id, [...list, mapItem(row)]);
  }

  return quotations.recordset.map((row) => mapQuotation(row, itemsByQuotation.get(row.id) ?? []));
}

/** Single quotation (with items) by ID, or null. */
export async function getQuotationById(id: number): Promise<QuotationDto | null> {
  const pool = await getPool();
  const columns = await quotationColumns(pool);

  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`SELECT ${columns} FROM quotations q WHERE q.id = @id`);
  if (result.recordset.length === 0) return null;

  const items = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`
      SELECT qi.id, qi.quotation_id, qi.item_type, qi.description,
             qi.quantity, qi.unit_price, qi.total_price, qi.sort_order
      FROM quotation_items qi
      WHERE qi.quotation_id = @id
      ORDER BY qi.sort_order ASC, qi.id ASC
    `);

  return mapQuotation(result.recordset[0], items.recordset.map(mapItem));
}

/** Whether the job already has an APPROVED quotation. */
export async function hasApprovedQuotation(workshopJobId: string): Promise<boolean> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('jobId', sql.NVarChar(100), workshopJobId)
    .query(`SELECT TOP 1 1 AS x FROM quotations WHERE workshop_job_id = @jobId AND status = 'APPROVED'`);
  return result.recordset.length > 0;
}

/** Insert a quotation + its items in one transaction. Returns the new quotation ID. */
export async function insertQuotation(data: NewQuotation): Promise<number> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const inserted = await new sql.Request(tx)
      .input('ref', sql.VarChar(30), data.quotationRef)
      .input('jobId', sql.NVarChar(100), data.workshopJobId)
      .input('woNum', sql.VarChar(30), data.woNum)
      .input('regno', sql.VarChar(20), data.vehicleRegno)
      .input('customer', sql.NVarChar(200), data.customerName)
      .input('subtotal', sql.Decimal(12, 2), data.subtotal)
      .input('tax', sql.Decimal(12, 2), data.taxAmount)
      .input('total', sql.Decimal(12, 2), data.totalAmount)
      .input('validUntil', sql.Date, data.validUntil)
      .input('notes', sql.NVarChar(sql.MAX), data.notes)
      .input('createdBy', sql.Int, data.createdBy)
      .input('assignedApprover', sql.Int, data.assignedApprover)
      .query(`
        INSERT INTO quotations (
          quotation_ref, workshop_job_id, wo_num, vehicle_regno, customer_name,
          subtotal, tax_amount, total_amount, status, valid_until, notes,
          created_by, assigned_approver, created_at, updated_at
        )
        OUTPUT INSERTED.id
        VALUES (
          @ref, @jobId, @woNum, @regno, @customer,
          @subtotal, @tax, @total, 'PENDING', @validUntil, @notes,
          @createdBy, @assignedApprover, SYSDATETIME(), SYSDATETIME()
        )
      `);
    const quotationId: number = inserted.recordset[0].id;

    for (const [index, item] of data.items.entries()) {
      await new sql.Request(tx)
        .input('quotationId', sql.Int, quotationId)
        .input('itemType', sql.VarChar(20), item.itemType)
        .input('description', sql.NVarChar(500), item.description)
        .input('quantity', sql.Decimal(10, 2), item.quantity)
        .input('unitPrice', sql.Decimal(12, 2), item.unitPrice)
        .input('totalPrice', sql.Decimal(12, 2), item.totalPrice)
        .input('sortOrder', sql.Int, index)
        .query(`
          INSERT INTO quotation_items (
            quotation_id, item_type, description, quantity,
            unit_price, total_price, sort_order, created_at
          )
          VALUES (
            @quotationId, @itemType, @description, @quantity,
            @unitPrice, @totalPrice, @sortOrder, SYSDATETIME()
          )
        `);
    }

    await tx.commit();
    return quotationId;
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}
