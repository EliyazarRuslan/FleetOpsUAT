import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { z } from 'zod';

const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce', 'ccr', 'srt', 'sales_exec',
] as const;

// Roles that also need a mobile app (mobile_users) account
const FIELD_ROLES: readonly string[] = ['ccr', 'srt', 'driver', 'recovery_team', 'inspector'];

const updateSchema = z.object({
  role: z.enum(ROLES).optional(),
  roles: z.array(z.enum(ROLES)).min(1).optional(),
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
  fullName: z.string().min(1).max(100).optional(),
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(255).optional(),
  phone: z.string().max(20).optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authUser = await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id);
    if (isNaN(userId)) return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    // Prevent self-deactivation / self-suspension — admins must not lock themselves out
    if (
      authUser.userId === userId &&
      parsed.data.status &&
      parsed.data.status !== 'active'
    ) {
      return NextResponse.json(
        { success: false, error: 'You cannot deactivate your own account' },
        { status: 400 },
      );
    }

    // Build parameterized query — no string interpolation of user input
    const pool = await getPool();
    const req = pool.request().input('id', sql.Int, userId);
    const sets: string[] = ['updated_at = GETDATE()'];

    if (parsed.data.roles) {
      // Multi-role update: set both role (primary) and roles (CSV)
      const primaryRole = parsed.data.roles[0];
      const rolesCsv = parsed.data.roles.join(',');
      req.input('role', sql.VarChar(30), primaryRole);
      req.input('roles', sql.NVarChar(255), rolesCsv);
      sets.push('role = @role');
      sets.push('roles = @roles');
    } else if (parsed.data.role) {
      // Legacy single-role update: update role only, leave roles column unchanged
      req.input('role', sql.VarChar(30), parsed.data.role);
      sets.push('role = @role');
    }
    if (parsed.data.status) {
      req.input('status', sql.VarChar(20), parsed.data.status);
      sets.push('status = @status');
    }
    if (parsed.data.fullName) {
      req.input('full_name', sql.NVarChar(100), parsed.data.fullName);
      sets.push('full_name = @full_name');
    }
    if (parsed.data.phone !== undefined) {
      req.input('phone', sql.VarChar(20), parsed.data.phone ?? null);
      sets.push('phone = @phone');
    }
    if (parsed.data.firstName) {
      req.input('first_name', sql.NVarChar(100), parsed.data.firstName);
      sets.push('first_name = @first_name');
    }
    if (parsed.data.lastName !== undefined) {
      req.input('last_name', sql.NVarChar(100), parsed.data.lastName ?? null);
      sets.push('last_name = @last_name');
    }
    // When first/last name provided, recompute full_name (unless fullName was explicitly given)
    if ((parsed.data.firstName || parsed.data.lastName !== undefined) && !parsed.data.fullName) {
      // We need to build full_name from whatever was supplied; if only one changes,
      // we fetch the current values from DB first
      const currentRow = await pool.request()
        .input('id_fn', sql.Int, userId)
        .query('SELECT first_name, last_name FROM users WHERE id = @id_fn');
      if (currentRow.recordset.length > 0) {
        const current = currentRow.recordset[0];
        const resolvedFirst = parsed.data.firstName ?? current.first_name ?? '';
        const resolvedLast = parsed.data.lastName !== undefined ? parsed.data.lastName : current.last_name ?? '';
        const computedFullName = [resolvedFirst, resolvedLast].filter(Boolean).join(' ');
        req.input('computed_full_name', sql.NVarChar(100), computedFullName);
        sets.push('full_name = @computed_full_name');
      }
    }
    if (parsed.data.email) {
      const emailLower = parsed.data.email.toLowerCase();
      // Duplicate email check
      const dupCheck = await pool.request()
        .input('dup_email', sql.VarChar(255), emailLower)
        .input('dup_id', sql.Int, userId)
        .query('SELECT id FROM users WHERE LOWER(email) = @dup_email AND id <> @dup_id');
      if (dupCheck.recordset.length > 0) {
        return NextResponse.json({ success: false, error: 'Email already in use' }, { status: 409 });
      }
      req.input('email', sql.VarChar(255), emailLower);
      sets.push('email = @email');
    }

    await req.query(`UPDATE users SET ${sets.join(', ')} WHERE id = @id`);

    // If updated roles now include a field role, ensure a mobile app account exists.
    // PATCH never carries a plaintext password, so reuse the web password_hash
    // (both systems store bcryptjs hashes). Never fail the request on mobile sync errors.
    const updatedRoles = parsed.data.roles ?? (parsed.data.role ? [parsed.data.role] : null);
    if (updatedRoles && updatedRoles.some((r) => FIELD_ROLES.includes(r))) {
      try {
        const userRow = await pool.request()
          .input('id_mobile', sql.Int, userId)
          .query('SELECT email, full_name, phone, password_hash FROM users WHERE id = @id_mobile');
        const webUser = userRow.recordset[0];
        if (webUser?.email && webUser.password_hash) {
          const mobileEmail = String(webUser.email).toLowerCase();
          await db.mobileUser.upsert({
            where: { email: mobileEmail },
            // Keep the existing mobile passwordHash on update — PATCH carries no
            // new password, and the mobile one may have been changed independently.
            update: {
              fullName: webUser.full_name || mobileEmail,
              phone: webUser.phone ?? null,
              active: true,
            },
            create: {
              email: mobileEmail,
              passwordHash: webUser.password_hash,
              fullName: webUser.full_name || mobileEmail,
              phone: webUser.phone ?? null,
              role: 'FIELD_OFFICER',
              active: true,
            },
          });
        }
      } catch (mobileError) {
        console.error('[settings/users PATCH] mobile user sync failed (web user updated):', mobileError);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users PATCH] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to update user' }, { status: 500 });
  }
}
