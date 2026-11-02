import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = [
  'cce',
  'customer_service',
  'finance',
  'super_admin',
  'branch_manager',
  'traffic_controller',
];
const CRUD_ROLES: Role[] = [
  'cce',
  'customer_service',
  'finance',
  'super_admin',
  'branch_manager',
];

const SOURCE_TYPES = ['BREAKDOWN', 'JOB', 'QUOTATION', 'CLAIM', 'DAMAGE'] as const;

function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

function todayStamp(): string {
  return todaySg().replace(/-/g, '');
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { number?: number; code?: string; message?: string };
  if (e.number === 2627 || e.number === 2601) return true;
  if (e.code === 'EREQUEST' && typeof e.message === 'string' &&
      (e.message.includes('UNIQUE') || e.message.includes('duplicate key'))) {
    return true;
  }
  return false;
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'customer-charges', { legacyRoles: READ_ROLES });

    const pool = await getReadPool();
    const url = new URL(request.url);
    const status = url.searchParams.get('status') ?? '';
    const customerCode = url.searchParams.get('customerCode') ?? '';
    const breakdownId = url.searchParams.get('breakdownId') ?? '';
    const jobId = url.searchParams.get('jobId') ?? '';
    const quotationId = url.searchParams.get('quotationId') ?? '';
    const category = url.searchParams.get('category') ?? '';
    const from = url.searchParams.get('from') ?? '';
    const to = url.searchParams.get('to') ?? '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') ?? '50')));

    const conditions: string[] = ['1=1'];
    const countReq = pool.request();
    const dataReq = pool.request();

    const bind = (name: string, type: sql.ISqlType | (() => sql.ISqlType), value: unknown) => {
      countReq.input(name, type as sql.ISqlType, value);
      dataReq.input(name, type as sql.ISqlType, value);
    };

    if (status) { conditions.push('status = @status'); bind('status', sql.NVarChar(32), status); }
    if (customerCode) { conditions.push('customer_code = @customerCode'); bind('customerCode', sql.NVarChar(50), customerCode); }
    if (breakdownId) { conditions.push('breakdown_id = @breakdownId'); bind('breakdownId', sql.NVarChar(100), breakdownId); }
    if (jobId) { conditions.push('job_id = @jobId'); bind('jobId', sql.NVarChar(100), jobId); }
    if (quotationId) {
      const q = parseInt(quotationId);
      if (!Number.isNaN(q)) { conditions.push('quotation_id = @quotationId'); bind('quotationId', sql.Int, q); }
    }
    if (category) { conditions.push('category = @category'); bind('category', sql.NVarChar(50), category); }
    if (from) { conditions.push('created_at >= @from'); bind('from', sql.DateTime2, new Date(from)); }
    if (to) { conditions.push('created_at <= @to'); bind('to', sql.DateTime2, new Date(to)); }

    const where = conditions.join(' AND ');
    const countResult = await countReq.query(`SELECT COUNT(*) AS total FROM fc_customer_charges WHERE ${where}`);
    const total = Number(countResult.recordset[0]?.total ?? 0);

    dataReq.input('offset', sql.Int, (page - 1) * limit);
    dataReq.input('limit', sql.Int, limit);
    const result = await dataReq.query(`
      SELECT id, charge_ref, source_type, breakdown_id, job_id, quotation_id,
             customer_code, customer_name, vehicle_id, category, amount, tax_amount,
             status, description, created_by_user_id, approved_by_user_id,
             sent_at, paid_at, created_at, updated_at
      FROM fc_customer_charges
      WHERE ${where}
      ORDER BY created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return NextResponse.json({
      success: true,
      data: result.recordset,
      meta: { total, page, limit },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load customer charges' }, { status: 500 });
  }
}

const createSchema = z.object({
  sourceType: z.enum(SOURCE_TYPES),
  breakdownId: z.string().max(100).optional(),
  jobId: z.string().max(100).optional(),
  quotationId: z.number().int().positive().optional(),
  customerCode: z.string().min(1).max(50),
  customerName: z.string().min(1).max(255),
  vehicleId: z.string().max(100).optional(),
  category: z.string().min(1).max(50),
  amount: z.number().nonnegative(),
  taxAmount: z.number().nonnegative().optional(),
  description: z.string().max(1000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'customer-charges', { legacyRoles: CRUD_ROLES });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    if (data.sourceType === 'BREAKDOWN' && !data.breakdownId) {
      return NextResponse.json({ success: false, error: 'breakdownId required for BREAKDOWN source' }, { status: 400 });
    }
    if (data.sourceType === 'JOB' && !data.jobId) {
      return NextResponse.json({ success: false, error: 'jobId required for JOB source' }, { status: 400 });
    }
    if (data.sourceType === 'QUOTATION' && !data.quotationId) {
      return NextResponse.json({ success: false, error: 'quotationId required for QUOTATION source' }, { status: 400 });
    }

    const pool = await getPool();

    // Atomic ref allocation: COUNT + INSERT in one statement under a locking hint
    // so concurrent creators serialize on the day's row range instead of racing a
    // read-modify-write. The charge_ref format is built in SQL to match exactly
    // `CC-YYYYMMDD-0001` (prefix from todayStamp(), 4-digit zero-padded daily seq).
    async function tryInsert(): Promise<{ id: string; chargeRef: string }> {
      const stamp = todayStamp();
      const id = newId();

      const result = await pool.request()
        .input('id', sql.NVarChar(100), id)
        .input('ref_prefix', sql.NVarChar(20), `CC-${stamp}-`)
        .input('stamp', sql.NVarChar(20), stamp)
        .input('source_type', sql.NVarChar(32), data.sourceType)
        .input('breakdown_id', sql.NVarChar(100), data.breakdownId ?? null)
        .input('job_id', sql.NVarChar(100), data.jobId ?? null)
        .input('quotation_id', sql.Int, data.quotationId ?? null)
        .input('customer_code', sql.NVarChar(50), data.customerCode)
        .input('customer_name', sql.NVarChar(255), data.customerName)
        .input('vehicle_id', sql.NVarChar(100), data.vehicleId ?? null)
        .input('category', sql.NVarChar(50), data.category)
        .input('amount', sql.Decimal(12, 2), data.amount)
        .input('tax_amount', sql.Decimal(12, 2), data.taxAmount ?? null)
        .input('description', sql.NVarChar(1000), data.description ?? null)
        .input('created_by', sql.Int, user.userId)
        .query(`
          INSERT INTO fc_customer_charges
            (id, charge_ref, source_type, breakdown_id, job_id, quotation_id,
             customer_code, customer_name, vehicle_id, category, amount, tax_amount,
             status, description, created_by_user_id, created_at, updated_at)
          OUTPUT INSERTED.charge_ref AS chargeRef
          SELECT
            @id,
            @ref_prefix + RIGHT('0000' + CAST(COUNT(*) + 1 AS varchar(10)), 4),
            @source_type, @breakdown_id, @job_id, @quotation_id,
            @customer_code, @customer_name, @vehicle_id, @category, @amount, @tax_amount,
            'DRAFT', @description, @created_by, GETDATE(), GETDATE()
          FROM fc_customer_charges WITH (UPDLOCK, HOLDLOCK)
          WHERE CONVERT(varchar(8), created_at, 112) = @stamp
        `);

      const chargeRef = result.recordset[0]?.chargeRef as string;
      return { id, chargeRef };
    }

    let inserted: { id: string; chargeRef: string };
    try {
      inserted = await tryInsert();
    } catch (err) {
      if (isUniqueViolation(err)) {
        inserted = await tryInsert();
      } else {
        throw err;
      }
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: inserted.id,
      summary: `Created ${data.sourceType} charge ${inserted.chargeRef} for ${data.customerName} — SGD ${data.amount.toFixed(2)}`,
    }).catch((e) => console.error('[customer-charges POST] audit failed:', e));

    return NextResponse.json(
      { success: true, data: { id: inserted.id, charge_ref: inserted.chargeRef, status: 'DRAFT' } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create customer charge' }, { status: 500 });
  }
}
