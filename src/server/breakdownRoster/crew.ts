import { getReadPool } from '@/lib/db';
import type { RosterCrewMember } from '@/lib/breakdownRoster/types';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';

/**
 * SRT crew eligible for the breakdown roster: every active mobile account
 * whose linked web user holds the `srt` role (mirrors SQL_HAS_SRT_ROLE in
 * src/server/recoveries/srtWeekLead.ts — duplicated here so that module can
 * import slots.ts without an import cycle) or whose mobile role is `srt`.
 * Role names are constants, never user input.
 */
const SQL_HAS_SRT_ROLE = `(u.role = 'srt' OR ',' + COALESCE(u.roles, '') + ',' LIKE '%,srt,%')`;

interface CrewRow {
  userId: string;
  name: string;
  email: string | null;
  active: boolean | number;
}

export async function loadCrew(): Promise<RosterCrewMember[]> {
  const pool = await getReadPool();
  const result = await pool.request().query<CrewRow>(`
    SELECT mu.id AS userId,
      COALESCE(
        NULLIF(LTRIM(RTRIM(u.full_name)), ''),
        NULLIF(LTRIM(RTRIM(mu.full_name)), ''),
        mu.email
      ) AS name,
      mu.email AS email,
      mu.active AS active
    FROM mobile_users mu
    LEFT JOIN users u ON LOWER(u.email) = LOWER(mu.email)
    WHERE mu.active = 1
      AND (${SQL_HAS_SRT_ROLE} OR LOWER(mu.role) = 'srt')
    ORDER BY name ASC
  `);
  // Service / test logins are never rostered.
  return withoutServiceAccounts(result.recordset, (r) => ({ email: r.email, name: r.name })).map((r) => ({
    userId: r.userId,
    name: r.name,
    email: r.email ?? null,
    active: Boolean(r.active),
  }));
}
