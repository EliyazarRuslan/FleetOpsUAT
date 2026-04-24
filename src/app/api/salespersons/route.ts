import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

/**
 * Salespersons master (fc_salespersons) API.
 *
 * GET  — list salespersons (read roles)
 * POST — create salesperson (super_admin only)
 *
 * Names are always normalized to UPPERCASE on write; the UI also renders them
 * uppercase. The schema for `fc_salespersons(id, name, active, created_at,
 * updated_at)` is created/populated by a sibling agent — this file assumes the
 * table already exists.
 */

const READ_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'finance',
  'customer_service',
  'rental_officer',
  'cce',
];

const createSchema = z.object({
  name: z.string().min(1).max(100),
});

interface SalespersonRow {
  id: number;
  name: string;
  active: boolean | number;
  created_at: Date;
  updated_at: Date;
}

function toDto(row: SalespersonRow) {
  return {
    id: row.id,
    name: row.name,
    active: Boolean(row.active),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }
    if (!READ_ROLES.includes(user.role)) {
      return NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
    }

    const activeOnly = request.nextUrl.searchParams.get('activeOnly') === '1';

    const pool = await getPool();
    const where = activeOnly ? 'WHERE active = 1' : '';
    const result = await pool.request().query<SalespersonRow>(
      `SELECT id, name, active, created_at, updated_at
       FROM fc_salespersons
       ${where}
       ORDER BY name ASC`,
    );

    return NextResponse.json({
      success: true,
      data: result.recordset.map(toDto),
    });
  } catch (error) {
    console.error('[salespersons GET]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load salespersons' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 },
      );
    }

    const name = parsed.data.name.trim().toUpperCase();
    if (name.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Name cannot be empty' },
        { status: 400 },
      );
    }

    const pool = await getPool();

    // Enforce uniqueness in-app for a nice 409 rather than a raw SQL error.
    const existing = await pool
      .request()
      .input('name', sql.VarChar(100), name)
      .query<{ id: number }>(
        `SELECT id FROM fc_salespersons WHERE name = @name`,
      );

    if (existing.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Salesperson with this name already exists' },
        { status: 409 },
      );
    }

    const insert = await pool
      .request()
      .input('name', sql.VarChar(100), name)
      .query<SalespersonRow>(
        `INSERT INTO fc_salespersons (name, active, created_at, updated_at)
         OUTPUT INSERTED.id, INSERTED.name, INSERTED.active,
                INSERTED.created_at, INSERTED.updated_at
         VALUES (@name, 1, SYSUTCDATETIME(), SYSUTCDATETIME())`,
      );

    return NextResponse.json(
      { success: true, data: toDto(insert.recordset[0]) },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error('[salespersons POST]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create salesperson' },
      { status: 500 },
    );
  }
}
