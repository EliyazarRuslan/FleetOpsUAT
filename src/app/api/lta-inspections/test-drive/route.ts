import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

/**
 * POST /api/lta-inspections/test-drive
 *
 * Self-contained test-drive logger for Module D. Records a single
 * `rental_events` row with `event_type = 'TEST_DRIVE'`; the driver / purpose /
 * outcome detail is packed into the `notes` column as a structured prefix so
 * the existing movement-history reader surfaces it without a schema change.
 */

const WRITE_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'rental_officer',
  'inspector',
  'workshop_staff',
  'cce',
  'customer_service',
];

const bodySchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  driverName: z.string().min(1).max(255),
  // ISO date (YYYY-MM-DD) from the form's <input type="date">.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  purpose: z.string().max(500).optional(),
  outcome: z.enum(['PASS', 'FAIL', 'INCONCLUSIVE']),
  notes: z.string().max(1000).optional(),
});

/** Packs the test-drive detail into a single human-readable notes string. */
function buildNotes(data: z.infer<typeof bodySchema>): string {
  const parts = [
    `Test drive on ${data.date}`,
    `Driver: ${data.driverName}`,
    `Outcome: ${data.outcome}`,
  ];
  if (data.purpose) parts.push(`Purpose: ${data.purpose}`);
  if (data.notes) parts.push(`Notes: ${data.notes}`);
  // rental_events.notes is NVarChar(1000) — clamp to stay within bounds.
  return parts.join(' | ').slice(0, 1000);
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'lta-inspections', 'test-drive', { legacyRoles: WRITE_ROLES });

    const raw = await request.json().catch(() => null);
    if (!raw) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const data = parsed.data;

    const pool = await getPool();
    const result = await pool
      .request()
      .input('assetId', sql.NVarChar(100), data.vehicleNumber)
      .input('eventType', sql.NVarChar(32), 'TEST_DRIVE')
      .input('notes', sql.NVarChar(1000), buildNotes(data))
      .input('performedBy', sql.Int, user.userId)
      .query(`
        INSERT INTO rental_events (asset_id, event_type, notes, performed_by, created_at)
        OUTPUT INSERTED.id
        VALUES (@assetId, @eventType, @notes, @performedBy, SYSUTCDATETIME())
      `);

    const id = result.recordset[0]?.id ?? null;

    return NextResponse.json({ success: true, data: { id } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta-inspections test-drive POST]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to log test drive' },
      { status: 500 },
    );
  }
}
