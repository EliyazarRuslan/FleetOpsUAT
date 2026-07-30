import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'node:crypto';
import { getPool, getReadPool, sql } from '@/lib/db';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const RECOVERY_ROLES: Role[] = ['recovery_team', 'super_admin', 'branch_manager'];
const EXCHANGE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];
const READ_ROLES: Role[] = [
  'recovery_team', 'cce', 'customer_service', 'super_admin',
  'branch_manager', 'traffic_controller', 'finance',
];

function cuid(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

function startOfTodayIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${dd}`;
}

const createSchema = z.object({
  type: z.enum(['RECOVERY', 'EXCHANGE']),
  breakdownId: z.string().max(100).optional(),
  jobId: z.string().max(100).optional(),
  customerCode: z.string().max(50).optional(),
  customerName: z.string().max(255).optional(),
  vehicleId: z.string().max(100).optional(),
  amount: z.number().nonnegative().optional(),
  validUntil: z.iso.datetime().optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'vouchers', { legacyRoles: READ_ROLES });

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');
    const status = searchParams.get('status');
    const breakdownId = searchParams.get('breakdownId');
    const jobId = searchParams.get('jobId');
    const customerCode = searchParams.get('customerCode');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50));

    const conditions: string[] = ['1 = 1'];
    if (type) conditions.push('v.type = @type');
    if (status) conditions.push('v.status = @status');
    if (breakdownId) conditions.push('v.breakdown_id = @breakdownId');
    if (jobId) conditions.push('v.job_id = @jobId');
    if (customerCode) conditions.push('v.customer_code = @customerCode');
    const where = conditions.join(' AND ');

    const pool = await getReadPool();

    const countReq = pool.request();
    if (type) countReq.input('type', sql.NVarChar(32), type);
    if (status) countReq.input('status', sql.NVarChar(32), status);
    if (breakdownId) countReq.input('breakdownId', sql.NVarChar(100), breakdownId);
    if (jobId) countReq.input('jobId', sql.NVarChar(100), jobId);
    if (customerCode) countReq.input('customerCode', sql.NVarChar(50), customerCode);
    const countResult = await countReq.query(`SELECT COUNT(*) AS total FROM fc_vouchers v WHERE ${where}`);
    const total = countResult.recordset[0]?.total ?? 0;

    const dataReq = pool.request();
    if (type) dataReq.input('type', sql.NVarChar(32), type);
    if (status) dataReq.input('status', sql.NVarChar(32), status);
    if (breakdownId) dataReq.input('breakdownId', sql.NVarChar(100), breakdownId);
    if (jobId) dataReq.input('jobId', sql.NVarChar(100), jobId);
    if (customerCode) dataReq.input('customerCode', sql.NVarChar(50), customerCode);
    dataReq.input('offset', sql.Int, (page - 1) * limit);
    dataReq.input('limit', sql.Int, limit);

    const result = await dataReq.query(`
      SELECT v.*, u.full_name AS issued_by_full_name, veh.vehicle_number
      FROM fc_vouchers v
      LEFT JOIN users u ON u.id = v.issued_by_user_id
      LEFT JOIN vehicles veh ON veh.id = v.vehicle_id
      WHERE ${where}
      ORDER BY v.issued_at DESC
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
    console.error('GET /api/vouchers error:', error);
    return NextResponse.json({ success: false, error: 'Failed to load vouchers' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    // Voucher type decides the legacy allowlist: recovery vouchers were the
    // recovery team's to issue, exchange vouchers the CCE side's.
    const data = parsed.data;
    const user = await requireModuleAction(request, 'vouchers', 'issue', {
      legacyRoles: data.type === 'RECOVERY' ? RECOVERY_ROLES : EXCHANGE_ROLES,
    });

    const pool = await getPool();

    // Atomic ref allocation: COUNT + INSERT in one statement under a locking hint
    // so concurrent issuers serialize on the day's row range instead of racing a
    // read-modify-write. The voucher_ref format is built in SQL to match exactly
    // `V-YYYYMMDD-0001` (prefix from todayYmd(), 4-digit zero-padded daily sequence).
    async function insertOnce() {
      const id = cuid();
      const req = pool.request()
        .input('id', sql.NVarChar(100), id)
        .input('ref_prefix', sql.NVarChar(20), `V-${todayYmd()}-`)
        .input('startOfDay', sql.DateTime2, startOfTodayIso())
        .input('type', sql.NVarChar(32), data.type)
        .input('status', sql.NVarChar(32), 'ISSUED')
        .input('breakdown_id', sql.NVarChar(100), data.breakdownId ?? null)
        .input('job_id', sql.NVarChar(100), data.jobId ?? null)
        .input('customer_code', sql.NVarChar(50), data.customerCode ?? null)
        .input('customer_name', sql.NVarChar(255), data.customerName ?? null)
        .input('vehicle_id', sql.NVarChar(100), data.vehicleId ?? null)
        .input('amount', sql.Decimal(12, 2), data.amount ?? null)
        .input('valid_until', sql.DateTime2, data.validUntil ?? null)
        .input('issued_by_user_id', sql.Int, user.userId)
        .input('notes', sql.NVarChar(1000), data.notes ?? null);

      const result = await req.query(`
        INSERT INTO fc_vouchers (
          id, voucher_ref, type, status, breakdown_id, job_id, customer_code,
          customer_name, vehicle_id, amount, valid_until, issued_by_user_id,
          issued_at, notes, created_at, updated_at
        )
        OUTPUT INSERTED.*
        SELECT
          @id,
          @ref_prefix + RIGHT('0000' + CAST(COUNT(*) + 1 AS varchar(10)), 4),
          @type, @status, @breakdown_id, @job_id, @customer_code,
          @customer_name, @vehicle_id, @amount, @valid_until, @issued_by_user_id,
          GETDATE(), @notes, GETDATE(), GETDATE()
        FROM fc_vouchers WITH (UPDLOCK, HOLDLOCK)
        WHERE issued_at >= @startOfDay
      `);
      return result.recordset[0];
    }

    let row;
    try {
      row = await insertOnce();
    } catch (err) {
      // UNIQUE collision on voucher_ref (race) — defense in depth: retry once
      const msg = err instanceof Error ? err.message : '';
      if (/UNIQUE|duplicate key|2627|2601/i.test(msg)) {
        row = await insertOnce();
      } else {
        throw err;
      }
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'vouchers', recordTable: 'fc_vouchers', recordId: String(row.id),
      summary: `Issued ${data.type} voucher ${row.voucher_ref} for ${data.customerName ?? data.customerCode ?? 'customer'} — SGD ${(data.amount ?? 0).toFixed(2)}`,
    }).catch((e) => console.error('[vouchers POST] audit failed:', e));

    return NextResponse.json({ success: true, data: row }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/vouchers error:', error);
    return NextResponse.json({ success: false, error: 'Failed to issue voucher' }, { status: 500 });
  }
}
