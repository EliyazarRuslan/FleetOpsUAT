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
      (acc, e) => ({
        ...acc,
        [e.token]: [
          ...(acc[e.token] ?? []),
          {
            eventType: e.event_type,
            status: e.status,
            remarks: e.remarks,
            photoUrl: e.photo_url,
            createdAt: toIso(e.created_at),
          },
        ],
      }),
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

    return NextResponse.json({ success: true, data });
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
