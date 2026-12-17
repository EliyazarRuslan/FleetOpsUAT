import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { THEME_PREF_KEY, themeSchema } from '@/lib/theme/theme';

/**
 * Per-user UI preferences — fc_user_preferences (user_id + pref_key → JSON).
 * Scoped to the logged-in user; every login keeps its own values (first
 * consumer: collapsed-groups state on the Vehicle Availability & Replacement
 * tabs). Not for security-relevant settings — display preferences only.
 */

const KEY_RE = /^[a-z0-9:_-]{1,100}$/i;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const key = new URL(request.url).searchParams.get('key') ?? '';
    if (!KEY_RE.test(key)) {
      return NextResponse.json({ success: false, error: 'Invalid preference key' }, { status: 400 });
    }

    const pool = await getReadPool();
    const result = await pool.request()
      .input('uid', sql.Int, user.userId)
      .input('key', sql.NVarChar(100), key)
      .query('SELECT value FROM fc_user_preferences WHERE user_id = @uid AND pref_key = @key');

    const raw = (result.recordset[0] as { value: string | null } | undefined)?.value ?? null;
    let value: unknown = null;
    if (raw != null) {
      try {
        value = JSON.parse(raw);
      } catch {
        value = null;
      }
    }
    return NextResponse.json({ success: true, data: { key, value } });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const putSchema = z.object({
  key: z.string().regex(KEY_RE, 'Invalid preference key'),
  /** Arbitrary JSON value; stored serialized (64KB cap keeps rows sane). */
  value: z.unknown(),
});

export async function PUT(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { key, value } = parsed.data;
    // Only reads translate legacy preferences. New saves must use the current schema.
    if (key.toLowerCase() === THEME_PREF_KEY && !themeSchema.safeParse(value).success) {
      return NextResponse.json({ success: false, error: 'Invalid theme' }, { status: 400 });
    }
    const serialized = JSON.stringify(value ?? null);
    if (serialized.length > 64_000) {
      return NextResponse.json({ success: false, error: 'Preference value too large' }, { status: 400 });
    }

    const pool = await getPool();
    await pool.request()
      .input('uid', sql.Int, user.userId)
      .input('key', sql.NVarChar(100), key)
      .input('value', sql.NVarChar(sql.MAX), serialized)
      .query(`
        MERGE fc_user_preferences AS t
        USING (VALUES (@uid, @key)) AS src(user_id, pref_key)
          ON t.user_id = src.user_id AND t.pref_key = src.pref_key
        WHEN MATCHED THEN UPDATE SET value = @value, updated_at = GETDATE()
        WHEN NOT MATCHED THEN INSERT (user_id, pref_key, value) VALUES (@uid, @key, @value);
      `);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[user-preferences PUT]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
