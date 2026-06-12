import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';

/**
 * POST /api/mobile/location/ping
 *
 * Mobile clients (CCR/SRT) report their GPS position. Stored as a PHONE
 * ping in fc_location_pings and surfaced on the Command Center traffic map
 * via GET /api/traffic/fleet-locations.
 *
 * Per-user throttle: if this mobile user already has a ping in the last
 * 10 seconds we skip the insert but still return 200 so clients never
 * treat throttling as an error.
 */

const bodySchema = z.object({
  // Bounded to the Singapore region.
  lat: z.number().min(1).max(2),
  lon: z.number().min(103).max(105),
  accuracy: z.number().optional(),
  vehicle: z.string().max(50).optional(),
  jobId: z.string().max(100).optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }
    const { lat, lon, accuracy, vehicle, jobId } = parsed.data;

    const readPool = await getReadPool();

    // Throttle: at most one stored ping per user per 10 seconds.
    const recent = await readPool
      .request()
      .input('mobileUserId', sql.NVarChar(100), mobileUser.id)
      .query<{ id: string }>(`
        SELECT TOP 1 id FROM fc_location_pings
        WHERE mobile_user_id = @mobileUserId
          AND source = 'PHONE'
          AND created_at > DATEADD(SECOND, -10, SYSUTCDATETIME())
      `);
    if (recent.recordset.length > 0) {
      return NextResponse.json({ success: true });
    }

    // Resolve display name: web users.full_name by email → mobile fullName → email.
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(
        `SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`,
      );
    const userName =
      userResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email;

    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.NVarChar(100), `lp_${crypto.randomBytes(12).toString('hex')}`)
      .input('mobileUserId', sql.NVarChar(100), mobileUser.id)
      .input('userName', sql.NVarChar(255), userName)
      .input('vehicle', sql.NVarChar(50), vehicle ?? null)
      .input('jobId', sql.NVarChar(100), jobId ?? null)
      .input('lat', sql.Float, lat)
      .input('lon', sql.Float, lon)
      .input('accuracy', sql.Float, accuracy ?? null)
      .query(`
        INSERT INTO fc_location_pings
          (id, source, mobile_user_id, user_name, vehicle, job_id, lat, lon, accuracy, raw_text)
        VALUES
          (@id, 'PHONE', @mobileUserId, @userName, @vehicle, @jobId, @lat, @lon, @accuracy, NULL)
      `);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[mobile location ping] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record location' },
      { status: 500 },
    );
  }
}
