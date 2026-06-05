import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/customer-charges/[id]/waive
 *
 * Non-terminal (DRAFT/SENT/DISPUTED) → WAIVED. Appends "Waive: <reason>" to
 * description (truncate to 1000).
 */

const bodySchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

const NON_TERMINAL = new Set(['DRAFT', 'SENT', 'DISPUTED']);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const { reason } = parsed.data;

    const pool = await getPool();
    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status, description FROM fc_customer_charges WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Not found' },
        { status: 404 },
      );
    }
    const row = existing.recordset[0] as {
      status: string;
      description: string | null;
    };
    if (!NON_TERMINAL.has(row.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot waive a charge in status ${row.status}` },
        { status: 400 },
      );
    }

    const note = `Waive: ${reason}`;
    const merged = row.description ? `${row.description}\n${note}` : note;
    const truncated = merged.length > 1000 ? merged.slice(0, 1000) : merged;

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('description', sql.NVarChar(1000), truncated)
      .query(`
        UPDATE fc_customer_charges
        SET status = 'WAIVED', description = @description, updated_at = GETDATE()
        WHERE id = @id
      `);

    return NextResponse.json({
      success: true,
      data: { id, status: 'WAIVED' },
    });
  } catch (error) {
    console.error('[mobile/customer-charges/waive]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to waive customer charge' },
      { status: 500 },
    );
  }
}
