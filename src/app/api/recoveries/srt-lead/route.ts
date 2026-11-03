import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReadPool } from '@/lib/db';
import { getUserFromRequest } from '@/lib/auth';
import { logActionAudit } from '@/server/audit';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';
import { getWeekLead, setWeekLead, weekStartSg, SQL_HAS_SRT_ROLE } from '@/server/recoveries/srtWeekLead';

/**
 * /api/recoveries/srt-lead — the "Nombor 1 SRT" (manual-nomination fallback).
 *
 * GET  → { weekStart, lead|null, roster } — `lead` is today's Breakdown Roster
 *        Main (assignedBy 'roster') or, when the roster has no Main today, the
 *        manual nomination for this week. `roster` is the assignable SRT crew
 *        (active web users holding the srt role WITH a mobile account, same
 *        actionability rule as /api/mobile/srt-roster).
 * POST → { mobileUserId } — CCE nominates a fallback lead for the current SGT
 *        week. It only takes effect on dates with no roster Main; the roster
 *        module is the primary place to change who is No. 1.
 */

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
      AND ${SQL_HAS_SRT_ROLE}
    ORDER BY name ASC
  `);
  // Service / test logins never appear in a people picker.
  return withoutServiceAccounts(result.recordset, (r) => ({ email: r.email, name: r.name }));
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
