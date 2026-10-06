import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
];

type TokenRow = {
  token: string;
  runner_name: string | null;
  runner_phone: string | null;
  created_at: Date | string | null;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
  submissions: number | null;
};

type EventRow = {
  token: string;
  event_type: string;
  status: string | null;
  remarks: string | null;
  photo_url: string | null;
  created_at: Date | string;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const STATUS_TO_RUNNER: Record<string, string> = {
  DISPATCHED: 'TO_START',
  ACK: 'EN_ROUTE',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'DELIVERED',
  CANCELLED: 'ISSUE',
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
    }

    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get('jobId');
    if (!jobId) {
      return NextResponse.json(
        { success: false, error: 'jobId query param required' },
        { status: 400 },
      );
    }

    const pool = await getPool();

    const tokensResult = await pool
      .request()
      .input('job_id', sql.VarChar(100), jobId)
      .query<TokenRow>(`
        SELECT token, runner_name, runner_phone, created_at, expires_at,
               revoked_at, submissions
        FROM fc_runner_tokens
        WHERE job_id = @job_id
        ORDER BY created_at DESC
      `);

    const tokens = tokensResult.recordset;
    if (tokens.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    const eventsResult = await pool
      .request()
      .input('job_id', sql.VarChar(100), jobId)
      .query<EventRow>(`
        SELECT e.token, e.event_type, e.status, e.remarks, e.photo_url, e.created_at
        FROM fc_runner_token_events e
        INNER JOIN fc_runner_tokens t ON t.token = e.token
        WHERE t.job_id = @job_id
        ORDER BY e.created_at ASC
      `);

    type EventOut = {
      eventType: string;
      status: string | null;
      remarks: string | null;
      photoUrl: string | null;
      createdAt: string | null;
    };

    const eventsByToken = eventsResult.recordset.reduce<
      Record<string, EventOut[]>
    >(
      (acc, e) => {
        (acc[e.token] ??= []).push({
          eventType: e.event_type,
          status: e.status,
          remarks: e.remarks,
          photoUrl: e.photo_url,
          createdAt: toIso(e.created_at),
        });
        return acc;
      },
      {},
    );

    const data = tokens.map((t) => {
      const events = eventsByToken[t.token] ?? [];
      // Latest STATUS_CHANGE, if any, defines the currentStatus.
      let currentStatus: string | null = null;
      for (let i = events.length - 1; i >= 0; i--) {
        const ev = events[i];
        if (ev.eventType === 'STATUS_CHANGE' && ev.status) {
          currentStatus = ev.status;
          break;
        }
      }
      return {
        token: t.token,
        runnerName: t.runner_name,
        runnerPhone: t.runner_phone,
        createdAt: toIso(t.created_at),
        expiresAt: toIso(t.expires_at),
        revokedAt: toIso(t.revoked_at),
        submissions: t.submissions ?? 0,
        currentStatus,
        events,
      };
    });

    // Union in mobile-app dispatches for this detailing job. Synthetic
    // "tokens" so the existing RunnerTimeline renders them identically.
    type MobileRow = {
      id: string;
      status: string;
      dispatched_at: Date | string;
      acknowledged_at: Date | string | null;
      completed_at: Date | string | null;
      cancelled_at: Date | string | null;
      runner_name: string | null;
      runner_phone: string | null;
      report_submitted_at: Date | string | null;
      report_id: string | null;
    };

    const mobileResult = await pool
      .request()
      .input('case_id', sql.NVarChar(100), jobId)
      .query<MobileRow>(`
        SELECT
          md.id,
          md.status,
          md.dispatched_at,
          md.acknowledged_at,
          md.completed_at,
          md.cancelled_at,
          mu.full_name AS runner_name,
          mu.phone AS runner_phone,
          dr.submitted_at AS report_submitted_at,
          dr.id AS report_id
        FROM fc_mobile_dispatches md
        LEFT JOIN mobile_users mu ON mu.id = md.mobile_user_id
        OUTER APPLY (
          -- The original filing: amendment rows (supersedes_report_id set) are
          -- excluded so the timeline keeps the first submit time.
          SELECT TOP 1 id, submitted_at
          FROM detailing_reports r
          WHERE r.detailing_job_id = md.case_id
            AND r.mobile_user_id = md.mobile_user_id
            AND r.supersedes_report_id IS NULL
          ORDER BY r.submitted_at DESC
        ) dr
        WHERE md.case_id = @case_id
        ORDER BY md.dispatched_at DESC
      `);


    const mobileData = mobileResult.recordset.map((m) => {
      const evs: EventOut[] = [
        {
          eventType: 'MOBILE_DISPATCHED',
          status: null,
          remarks: 'Dispatched to mobile app',
          photoUrl: null,
          createdAt: toIso(m.dispatched_at),
        },
      ];
      if (m.acknowledged_at) {
        evs.push({
          eventType: 'MOBILE_ACK',
          status: null,
          remarks: 'Runner opened job',
          photoUrl: null,
          createdAt: toIso(m.acknowledged_at),
        });
      }
      if (m.report_submitted_at) {
        evs.push({
          eventType: 'REPORT_SUBMITTED',
          status: null,
          remarks: 'Detailing form submitted',
          photoUrl: null,
          createdAt: toIso(m.report_submitted_at),
        });
      }
      if (m.completed_at) {
        evs.push({
          eventType: 'MOBILE_COMPLETED',
          status: null,
          remarks: 'Mobile dispatch closed',
          photoUrl: null,
          createdAt: toIso(m.completed_at),
        });
      }
      if (m.cancelled_at) {
        evs.push({
          eventType: 'MOBILE_CANCELLED',
          status: null,
          remarks: 'Mobile dispatch cancelled',
          photoUrl: null,
          createdAt: toIso(m.cancelled_at),
        });
      }
      return {
        token: `mobile:${m.id}`,
        runnerName: m.runner_name ? `${m.runner_name} (Mobile)` : 'Mobile runner',
        runnerPhone: m.runner_phone,
        createdAt: toIso(m.dispatched_at),
        expiresAt: null,
        revokedAt: m.cancelled_at ? toIso(m.cancelled_at) : null,
        submissions: m.report_id ? 1 : 0,
        currentStatus: STATUS_TO_RUNNER[m.status] ?? null,
        events: evs,
      };
    });

    return NextResponse.json({ success: true, data: [...data, ...mobileData] });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to load runner tokens',
      },
      { status: 500 },
    );
  }
}
