import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { z } from 'zod';
import { getValidRoleKeys } from '@/server/customRoles';
import { logPatchAudit } from '@/server/audit';
import { clearDisplayNameCache } from '@/server/detailing/displayNames';

// Roles that also need a mobile app (mobile_users) account
const FIELD_ROLES: readonly string[] = ['ccr', 'srt', 'driver', 'recovery_team', 'inspector'];

const USER_AUDIT_FIELDS: Record<string, string> = {
  role: 'Primary Role', roles: 'Roles', status: 'Status', fullName: 'Full Name',
  firstName: 'First Name', lastName: 'Last Name', email: 'Email', phone: 'Phone',
};

const ROLE_KEY = z.string().regex(/^[a-z][a-z0-9_]{1,29}$/, 'Invalid role');

const updateSchema = z.object({
  role: ROLE_KEY.optional(),
  roles: z.array(ROLE_KEY).min(1).optional(),
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
  fullName: z.string().min(1).max(100).optional(),
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.email().max(255).optional(),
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

    // Roles are no longer a fixed enum — validate against built-in + custom
    // roles (fc_custom_roles).
    const requestedRoles = [
      ...(parsed.data.roles ?? []),
      ...(parsed.data.role ? [parsed.data.role] : []),
    ];
    if (requestedRoles.length > 0) {
      const validRoles = await getValidRoleKeys();
      const unknown = requestedRoles.filter((r) => !validRoles.has(r));
      if (unknown.length > 0) {
        return NextResponse.json({ success: false, error: `Unknown role(s): ${unknown.join(', ')}` }, { status: 400 });
      }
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
    // Capture the OLD email + current role set before the UPDATE so the mobile
    // sync below can (a) re-key an existing mobile_users row when the email
    // changes (avoid orphaning) and (b) decide active state when only status
    // changed (no roles in this request).
    const preUpdate = await pool.request()
      .input('id_pre', sql.Int, userId)
      .query<{ email: string | null; role: string | null; roles: string | null }>(
        'SELECT email, role, roles FROM users WHERE id = @id_pre',
      );
    const oldEmailLower = preUpdate.recordset[0]?.email
      ? String(preUpdate.recordset[0].email).toLowerCase()
      : null;
    const existingRoles = ((): string[] => {
      const row = preUpdate.recordset[0];
      if (!row) return [];
      const csv = (row.roles ?? '').trim();
      if (csv) return csv.split(',').map((r) => r.trim()).filter(Boolean);
      return row.role ? [row.role] : [];
    })();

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

    // The planner resolves assigned CCR/SRT names through this cache, so a
    // rename must land on the board now rather than after the 60s TTL.
    clearDisplayNameCache();

    // Compliance trail. PATCH never carries a password, so nothing sensitive
    // can reach the log; old values come from the preUpdate row above.
    logPatchAudit(
      authUser, 'settings', 'users', String(userId),
      Object.fromEntries(
        Object.entries(parsed.data).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v ?? '')]),
      ),
      USER_AUDIT_FIELDS,
      {
        email: oldEmailLower,
        role: preUpdate.recordset[0]?.role ?? null,
        roles: existingRoles.join(','),
      },
    ).catch((e) => console.error('[settings/users PATCH] audit failed:', e));

    // ── Mobile (mobile_users) sync ────────────────────────────────────────
    // Keep the driver-facing mobile account consistent with the web user on
    // every edit. PATCH never carries a plaintext password, so reuse the web
    // password_hash (both systems store bcryptjs hashes). Never fail the
    // request on mobile sync errors.
    //
    // Effective post-update role set: the roles in this request if provided,
    // otherwise whatever the user already held (so a name/phone/status edit
    // still routes correctly).
    const updatedRoles = parsed.data.roles ?? (parsed.data.role ? [parsed.data.role] : null);
    const effectiveRoles = updatedRoles ?? existingRoles;
    const holdsFieldRole = effectiveRoles.some((r) => FIELD_ROLES.includes(r));
    // Tri-state desired active flag derived only from an explicit status edit:
    //   - status -> not active  => force mobile active=false (lock driver out)
    //   - status -> active      => force mobile active=true (only if field role)
    //   - no status change      => leave existing mobile active untouched
    const desiredActive: boolean | null = parsed.data.status
      ? parsed.data.status === 'active' && holdsFieldRole
      : null;

    try {
      const userRow = await pool.request()
        .input('id_mobile', sql.Int, userId)
        .query<{ email: string | null; full_name: string | null; phone: string | null; password_hash: string | null }>(
          'SELECT email, full_name, phone, password_hash FROM users WHERE id = @id_mobile',
        );
      const webUser = userRow.recordset[0];
      const newEmail = webUser?.email ? String(webUser.email).toLowerCase() : null;

      if (newEmail) {
        // Locate the existing mobile row, preferring a match on the OLD email
        // (handles an in-flight email change) then the new email.
        const existingMobile =
          (oldEmailLower
            ? await db.mobileUser.findUnique({ where: { email: oldEmailLower } })
            : null) ?? (await db.mobileUser.findUnique({ where: { email: newEmail } }));

        if (existingMobile) {
          // Row exists → always sync fullName/phone, re-key the email if it
          // changed (so the old row is not orphaned), and apply the desired
          // active flag when status changed.
          await db.mobileUser.update({
            where: { id: existingMobile.id },
            data: {
              email: newEmail,
              fullName: webUser?.full_name || newEmail,
              phone: webUser?.phone ?? null,
              ...(desiredActive === null ? {} : { active: desiredActive }),
            },
          });
        } else if (holdsFieldRole && webUser?.password_hash) {
          // No mobile row yet → create one only when the user holds a mobile/
          // field role (preserves the original role-gated CREATE behavior).
          await db.mobileUser.create({
            data: {
              email: newEmail,
              passwordHash: webUser.password_hash,
              fullName: webUser.full_name || newEmail,
              phone: webUser.phone ?? null,
              role: 'FIELD_OFFICER',
              // A brand-new account follows the status edit when present,
              // otherwise defaults to active.
              active: desiredActive === null ? true : desiredActive,
            },
          });
        }
      }
    } catch (mobileError) {
      console.error('[settings/users PATCH] mobile user sync failed (web user updated):', mobileError);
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
