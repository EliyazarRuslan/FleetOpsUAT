import { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';

/**
 * GET /api/mobile/srt-roster
 *
 * Roster behind the mobile "assign to" picker. Same crew definition the web
 * Settings roster uses (/api/settings/pickup-runners?crew=1): active web users
 * holding BOTH ccr and srt. The extra INNER JOIN onto mobile_users is what
 * makes this list actionable — an assignment needs a web users.id (the
 * breakdown_cases.assigned_to FK is an int) AND a mobile account to receive the
 * job, so anyone missing either identity is filtered out rather than offered
 * and then rejected at assign time.
 */

// SQL predicate for "user holds role r" across the single `role` column and the
// CSV `roles` column. Role names are constants here, never user input.
const hasRole = (r: 'ccr' | 'srt') =>
  `(u.role = '${r}' OR ',' + COALESCE(u.roles, '') + ',' LIKE '%,${r},%')`;

interface RosterRow {
  mobileUserId: string;
  webUserId: number;
  name: string;
  email: string;
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const pool = await getReadPool();
    const result = await pool.request().query<RosterRow>(`
      SELECT mu.id AS mobileUserId,
        u.id AS webUserId,
        COALESCE(
          NULLIF(LTRIM(RTRIM(u.full_name)), ''),
          NULLIF(LTRIM(RTRIM(mu.full_name)), ''),
          u.email
        ) AS name,
        u.email AS email
      FROM users u
      INNER JOIN mobile_users mu
        ON LOWER(mu.email) = LOWER(u.email)
        AND mu.active = 1
      WHERE u.status = 'active'
        AND ${hasRole('ccr')}
        AND ${hasRole('srt')}
      ORDER BY name ASC
    `);

    // Service / test logins never appear in a people picker.
    const data = withoutServiceAccounts(result.recordset, (r) => ({ email: r.email, name: r.name }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/srt-roster]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load SRT roster' },
      { status: 500 },
    );
  }
}
