import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import { getUserFromRequest } from '@/lib/auth';
import { logActionAudit } from '@/server/audit';
import { getWeekLead, setWeekLead, weekStartSg } from '@/server/recoveries/srtWeekLead';

/**
 * /api/recoveries/srt-lead — the week's "Nombor 1 SRT" nomination.
 *
 * GET  → { weekStart, lead|null, roster } — roster is the assignable SRT crew
 *        (active web users holding the srt role WITH a mobile account, same
 *        actionability rule as /api/mobile/srt-roster).
 * POST → { mobileUserId } — CCE nominates the lead for the current SGT week.
 *        Re-posting overwrites the week's nomination.
 */

// SQL predicate for "user holds role r" across the single `role` column and
// the CSV `roles` column. Role name is a constant here, never user input.
const HAS_SRT_ROLE =
  `(u.role = 'srt' OR ',' + COALESCE(u.roles, '') + ',' LIKE '%,srt,%')`;

interface RosterRow {
  mobileUserId: string;
  webUserId: number;
  name: string;
  email: string;
}

async function loadRoster(): Promise<RosterRow[]> {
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
      AND ${HAS_SRT_ROLE}
    ORDER BY name ASC
  `);
  return result.recordset;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    const [lead, roster] = await Promise.all([getWeekLead(), loadRoster()]);
    return NextResponse.json({
      success: true,
      data: { weekStart: weekStartSg(), lead, roster },
    });
  } catch (error) {
    console.error('[recoveries/srt-lead GET]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load the SRT lead' },
      { status: 500 },
    );
  }
}

const postSchema = z.object({
  mobileUserId: z.string().min(1).max(100),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const roster = await loadRoster();
    const chosen = roster.find((r) => r.mobileUserId === parsed.data.mobileUserId);
    if (!chosen) {
      return NextResponse.json(
        { success: false, error: 'Selected SRT is not on the assignable roster' },
        { status: 404 },
      );
    }

    const lead = await setWeekLead({
      mobileUserId: chosen.mobileUserId,
      webUserId: chosen.webUserId,
      name: chosen.name,
      email: chosen.email,
      assignedBy: user.email,
    });

    logActionAudit(
      { userId: user.userId, email: user.email },
      {
        action: 'UPDATE',
        module: 'recoveries',
        recordTable: 'fc_srt_week_leads',
        recordId: lead.weekStart,
        summary: `Nominated ${chosen.name} as No. 1 SRT for week ${lead.weekStart}`,
      },
    ).catch((e) => console.error('[recoveries/srt-lead POST] audit failed:', e));

    return NextResponse.json({ success: true, data: { lead } });
  } catch (error) {
    console.error('[recoveries/srt-lead POST]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to set the SRT lead' },
      { status: 500 },
    );
  }
}
