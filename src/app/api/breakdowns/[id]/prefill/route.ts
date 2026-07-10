import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { db } from '@/server/db';

/**
 * GET/PUT /api/breakdowns/[id]/prefill
 *
 * CCE-entered SRT form payload for a breakdown case (fc_breakdown_prefills).
 * Filled on the desktop Recoveries page before "Send Runner Link"; served to
 * the mobile runner form via /api/mobile/assignments so the runner sees the
 * information the CCE already keyed in.
 */

const ALLOWED_ROLES = new Set([
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
]);

/** Mirrors BreakdownFormState (src/components/mobile/breakdown/types.ts). */
const prefillSchema = z
  .object({
    activationDate: z.string().max(10),
    activationTime: z.string().max(5),
    callTakenBy: z.string().max(200),
    jobType: z.string().max(20),
    vehicleNumber: z.string().max(20),
    model: z.string().max(255),
    company: z.string().max(255),
    callerName: z.string().max(200),
    callerPhone: z.string().max(50),
    location: z.string().max(500),
    breakdownDetails: z.string().max(4000),
    remarks: z.string().max(4000),
    replacementNeeded: z.boolean().nullable(),
    // Optional for backwards compat with clients that predate the field.
    replacementVehicle: z.string().max(20).optional().default(''),
    workshop: z.string().max(255),
    accidentTo: z.string().max(255),
    towingVendor: z.string().max(255),
    towPhone: z.string().max(50),
    regDate: z.string().max(10),
    keyPressRemoteOnly: z.boolean(),
    keyPressManualOnly: z.boolean(),
    cceCustomer: z.boolean(),
    dfsFmp: z.boolean(),
    nextServicingMileage: z.string().max(20),
    obuInstallBy: z.string().max(100),
    obuNumber: z.string().max(100),
    vep: z.boolean(),
    noReplClause: z.boolean(),
  })
  .partial();

function forbidden() {
  return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.has(user.role)) return forbidden();

    const { id } = await params;
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`SELECT payload FROM fc_breakdown_prefills WHERE breakdown_case_id = @id`);

    const raw = result.recordset[0]?.payload as string | undefined;
    let data: unknown = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
    }
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.has(user.role)) return forbidden();

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = prefillSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid prefill payload' }, { status: 400 });
    }

    const exists = await db.breakdownCase.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return NextResponse.json({ success: false, error: 'Breakdown case not found' }, { status: 404 });

    const payload = JSON.stringify(parsed.data);
    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('payload', sql.NVarChar(sql.MAX), payload)
      .input('updatedBy', sql.Int, user.userId)
      .query(`
        MERGE fc_breakdown_prefills AS t
        USING (SELECT @id AS breakdown_case_id) AS s
        ON t.breakdown_case_id = s.breakdown_case_id
        WHEN MATCHED THEN
          UPDATE SET payload = @payload, updated_by = @updatedBy, updated_at = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN
          INSERT (breakdown_case_id, payload, updated_by, updated_at)
          VALUES (@id, @payload, @updatedBy, SYSUTCDATETIME());
      `);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
