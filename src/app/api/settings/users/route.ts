import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError, hashPassword } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { z } from 'zod';

const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce', 'ccr', 'sales_exec',
] as const;

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getReadPool();
    const users = await pool.request().query(`
      SELECT id, email, full_name, role, branch_id, status, must_change_password, last_login_at, created_at
      FROM users ORDER BY id
    `);

    const access = await pool.request().query(`
      SELECT role, nav_href, has_access FROM nav_access ORDER BY role, nav_href
    `);

    const moduleMap: Record<string, string[]> = {};
    for (const row of access.recordset) {
      if (row.has_access) {
        if (!moduleMap[row.role]) moduleMap[row.role] = [];
        moduleMap[row.role].push(row.nav_href);
      }
    }

    return NextResponse.json({ success: true, data: users.recordset, moduleAccess: moduleMap });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load users' }, { status: 500 });
  }
}

const createSchema = z.object({
  email: z.string().email().max(255),
  fullName: z.string().min(1).max(100),
  phone: z.string().max(20).optional(),
  role: z.enum(ROLES),
  password: z.string().min(8).max(128),
});

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { email, fullName, phone, role, password } = parsed.data;
    const passwordHash = await hashPassword(password);

    const pool = await getPool();

    const existing = await pool.request()
      .input('email', sql.VarChar(255), email.toLowerCase())
      .query('SELECT id FROM users WHERE LOWER(email) = @email');

    if (existing.recordset.length > 0) {
      return NextResponse.json({ success: false, error: 'Email already exists' }, { status: 409 });
    }

    await pool.request()
      .input('email', sql.VarChar(255), email.toLowerCase())
      .input('full_name', sql.NVarChar(100), fullName)
      .input('phone', sql.VarChar(20), phone ?? null)
      .input('role', sql.VarChar(30), role)
      .input('password_hash', sql.VarChar(255), passwordHash)
      .input('status', sql.VarChar(20), 'active')
      .input('must_change_password', sql.Bit, 1)
      .query(`
        INSERT INTO users (email, full_name, phone, role, password_hash, status, must_change_password, created_at, updated_at)
        VALUES (@email, @full_name, @phone, @role, @password_hash, @status, @must_change_password, GETDATE(), GETDATE())
      `);

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create user' }, { status: 500 });
  }
}
