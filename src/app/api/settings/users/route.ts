import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError, hashPassword } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { z } from 'zod';
import { parseRolesCsv } from '@/types/auth';
import { getValidRoleKeys } from '@/server/customRoles';
import { logActionAudit } from '@/server/audit';
import { isServiceAccount } from '@/server/people/serviceAccounts';

// Roles that also need a mobile app (mobile_users) account
const FIELD_ROLES: readonly string[] = ['ccr', 'srt', 'driver', 'recovery_team', 'inspector'];

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getReadPool();
    const users = await pool.request().query(`
      SELECT id, email, full_name, first_name, last_name, phone, role, roles, branch_id, status,
             must_change_password, last_login_at, created_at, failed_login_count, locked_until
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

    const mapped = users.recordset.map((row) => ({
      ...row,
      roles: parseRolesCsv(row.roles as string | null | undefined, row.role),
      // Admins still manage service / test logins here; pickers leave them out.
      is_service_account: isServiceAccount({ email: row.email, name: row.full_name }),
    }));

    return NextResponse.json({ success: true, data: mapped, moduleAccess: moduleMap });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load users' }, { status: 500 });
  }
}

const createSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().max(100).optional(),
  email: z.email().max(255),
  phone: z.string().max(20).optional(),
  roles: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,29}$/, 'Invalid role')).min(1),
  password: z.string().min(8).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { firstName, lastName, email, phone, roles, password } = parsed.data;

    // Roles are no longer a fixed enum — validate against built-in + custom
    // roles (fc_custom_roles).
    const validRoles = await getValidRoleKeys();
    const unknown = roles.filter((r) => !validRoles.has(r));
    if (unknown.length > 0) {
      return NextResponse.json({ success: false, error: `Unknown role(s): ${unknown.join(', ')}` }, { status: 400 });
    }

    const primaryRole = roles[0];
    const rolesCsv = roles.join(',');
    const fullName = [firstName, lastName].filter(Boolean).join(' ');
    const passwordHash = await hashPassword(password);

    const pool = await getPool();

    const existing = await pool.request()
      .input('email', sql.VarChar(255), email.toLowerCase())
      .query('SELECT id FROM users WHERE LOWER(email) = @email');

    if (existing.recordset.length > 0) {
      return NextResponse.json({ success: false, error: 'Email already exists' }, { status: 409 });
    }

    const inserted = await pool.request()
      .input('email', sql.VarChar(255), email.toLowerCase())
      .input('first_name', sql.NVarChar(100), firstName)
      .input('last_name', sql.NVarChar(100), lastName ?? null)
      .input('full_name', sql.NVarChar(100), fullName)
      .input('phone', sql.VarChar(20), phone ?? null)
      .input('role', sql.VarChar(30), primaryRole)
      .input('roles', sql.NVarChar(255), rolesCsv)
      .input('password_hash', sql.VarChar(255), passwordHash)
      .input('status', sql.VarChar(20), 'active')
      .input('must_change_password', sql.Bit, 1)
      .query(`
        INSERT INTO users (email, first_name, last_name, full_name, phone, role, roles, password_hash, status, must_change_password, created_at, updated_at)
        OUTPUT INSERTED.id
        VALUES (@email, @first_name, @last_name, @full_name, @phone, @role, @roles, @password_hash, @status, @must_change_password, GETDATE(), GETDATE())
      `);

    // Never log the password or its hash — identity and roles only.
    logActionAudit(actor, {
      action: 'CREATE', module: 'settings', recordTable: 'users',
      recordId: String(inserted.recordset[0]?.id ?? email.toLowerCase()),
      newValue: JSON.stringify({ email: email.toLowerCase(), fullName, roles }),
      summary: `Created user ${email.toLowerCase()} (${fullName}) with roles ${rolesCsv}`,
    }).catch((e) => console.error('[settings/users POST] audit failed:', e));

    // Field roles also get a mobile app account (same credentials — both are bcryptjs hashes).
    // Web user is already committed; never fail the request on mobile sync errors.
    if (roles.some((r) => FIELD_ROLES.includes(r))) {
      try {
        await db.mobileUser.upsert({
          where: { email: email.toLowerCase() },
          update: {
            passwordHash,
            fullName,
            phone: phone ?? null,
            active: true,
          },
          create: {
            email: email.toLowerCase(),
            passwordHash,
            fullName,
            phone: phone ?? null,
            role: 'FIELD_OFFICER',
            active: true,
          },
        });
      } catch (mobileError) {
        console.error('[settings/users] mobile user sync failed (web user created):', mobileError);
      }
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users] create failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to create user' }, { status: 500 });
  }
}
