import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, requireRole, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { rolesOf } from '@/types/auth';
import { isServiceAccount } from '@/server/people/serviceAccounts';

/**
 * Quotation approver pool (Settings → Approvals).
 *
 * GET  — any authenticated staff (the quotation form needs the list to route
 *        a quotation to a specific approver).
 * POST / DELETE — super_admin only.
 *
 * Approval rule enforced by the approve/reject routes:
 *   assigned_approver set → only that user (or super_admin);
 *   else pool non-empty   → any pool member (or super_admin);
 *   else                  → legacy role check.
 *
 * Service / test logins are left out of the picker list. Settings → Approvals
 * passes ?includeService=1 (honoured for super_admin only) so admins can still
 * see and remove one that is already in the pool; each row carries
 * `isServiceAccount` for that view.
 */

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT a.id, a.user_id,
             COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), u.email) AS name,
             u.email
      FROM fc_quotation_approvers a
      JOIN users u ON u.id = a.user_id
      WHERE u.status = 'active'
      ORDER BY name ASC
    `);
    const includeService = request.nextUrl.searchParams.get('includeService') === '1'
      && rolesOf(user).includes('super_admin');
    const data = result.recordset
      .map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        email: r.email,
        isServiceAccount: isServiceAccount({ email: r.email, name: r.name }),
      }))
      .filter((r) => includeService || !r.isServiceAccount);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[quotation-approvers GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load approvers' }, { status: 500 });
  }
}

const addSchema = z.object({ userId: z.number().int().positive() });

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    const parsed = addSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const pool = await getPool();
    // Service / test logins are never people — the picker hides them, and the
    // API refuses them so a crafted request can't route quotations to one.
    const person = await pool.request()
      .input('uid', sql.Int, parsed.data.userId)
      .query<{ email: string; full_name: string | null }>('SELECT email, full_name FROM users WHERE id = @uid');
    const target = person.recordset[0];
    if (!target) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }
    if (isServiceAccount({ email: target.email, name: target.full_name })) {
      return NextResponse.json({ success: false, error: 'Service and test accounts cannot be approvers' }, { status: 400 });
    }

    const exists = await pool.request()
      .input('uid', sql.Int, parsed.data.userId)
      .query('SELECT 1 FROM fc_quotation_approvers WHERE user_id = @uid');
    if (exists.recordset[0]) {
      return NextResponse.json({ success: false, error: 'User is already an approver' }, { status: 409 });
    }

    await pool.request()
      .input('uid', sql.Int, parsed.data.userId)
      .query('INSERT INTO fc_quotation_approvers (user_id) VALUES (@uid)');
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[quotation-approvers POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add approver' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const id = parseInt(new URL(request.url).searchParams.get('id') ?? '', 10);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });
    }

    const pool = await getPool();
    await pool.request().input('id', sql.Int, id)
      .query('DELETE FROM fc_quotation_approvers WHERE id = @id');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[quotation-approvers DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove approver' }, { status: 500 });
  }
}
