import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';

type TokenRow = {
  token: string;
  pin_hash: string | null;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
};

// PIN is optional: new dispatch tokens carry no PIN (NULL pin_hash) and verify
// by token alone. Legacy tokens that still have a pin_hash require the PIN.
const verifySchema = z.object({
  pin: z.string().regex(/^\d{4}$/u, 'PIN must be 4 digits').optional(),
});

function isExpired(expiresAt: Date | string | null): boolean {
  if (!expiresAt) return false;
  const exp = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return exp.getTime() <= Date.now();
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  try {
    const { token } = await params;

    // Empty/absent body is valid now that the PIN is optional.
    const body = await request.json().catch(() => ({}));
    const parsed = verifySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid PIN' },
        { status: 400 },
      );
    }

    const pool = await getPool();

    const result = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<TokenRow>(`
        SELECT token, pin_hash, expires_at, revoked_at
        FROM fc_runner_tokens
        WHERE token = @token
      `);

    const row = result.recordset[0];
    if (!row) {
      return NextResponse.json(
        { success: false, error: 'Token not found' },
        { status: 404 },
      );
    }
    if (row.revoked_at) {
      return NextResponse.json(
        { success: false, error: 'Token revoked' },
        { status: 403 },
      );
    }
    if (isExpired(row.expires_at)) {
      return NextResponse.json(
        { success: false, error: 'Token expired' },
        { status: 403 },
      );
    }

    // Legacy tokens still carry a pin_hash and require the PIN; new tokens
    // (NULL/empty pin_hash) verify by token alone.
    const requiresPin = typeof row.pin_hash === 'string' && row.pin_hash.length > 0;
    if (requiresPin) {
      if (!parsed.data.pin) {
        return NextResponse.json(
          { success: false, code: 'PIN_REQUIRED', error: 'PIN required' },
          { status: 401 },
        );
      }
      const matches = await bcrypt.compare(parsed.data.pin, row.pin_hash as string);
      if (!matches) {
        return NextResponse.json(
          { success: false, error: 'Invalid PIN' },
          { status: 400 },
        );
      }
    }

    // Log VERIFIED event (non-fatal)
    try {
      const ip =
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        null;
      const ua = request.headers.get('user-agent') || null;

      await pool
        .request()
        .input('token', sql.VarChar(100), token)
        .input('event_type', sql.VarChar(20), 'VERIFIED')
        .input('ip', sql.VarChar(64), ip)
        .input('user_agent', sql.NVarChar(500), ua)
        .query(`
          INSERT INTO fc_runner_token_events (
            token, event_type, status, remarks, photo_url, ip, user_agent, created_at
          )
          VALUES (
            @token, @event_type, NULL, NULL, NULL, @ip, @user_agent, SYSUTCDATETIME()
          )
        `);
    } catch (evErr) {
      console.error('[runner verify] VERIFIED log failed:', evErr);
    }

    const response = NextResponse.json({ success: true });
    // Scope cookie to this token's API subtree so verifying one token does not
    // grant access to another.
    response.cookies.set(`rt_${token}`, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: `/api/runner/${token}`,
      maxAge: 60 * 60 * 24, // 24h
    });
    return response;
  } catch (err) {
    console.error('[runner verify] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to verify link' },
      { status: 500 },
    );
  }
}
