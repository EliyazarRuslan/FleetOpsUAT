import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { listCustody } from '@/server/replacements/custody';

/**
 * Vehicle custody lookup (web).
 *
 * Answers summons tracing for CCEs: given a vehicle and (optionally) an
 * instant in time, returns who physically had custody of it. Read-only —
 * custody legs are opened/closed from the mobile app. See
 * `src/server/replacements/custody.ts` for the system of record.
 */

const querySchema = z.object({
  vehicle: z.string().trim().min(1, 'Vehicle number is required').max(20),
  // datetime-local sends no timezone; accept a plain ISO-ish string and let
  // listCustody() (new Date(...)) interpret it. Must still parse to a date.
  at: z
    .string()
    .trim()
    .min(1)
    .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid datetime')
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      vehicle: url.searchParams.get('vehicle') ?? '',
      at: url.searchParams.get('at') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }

    const pool = await getReadPool();
    const data = await listCustody(pool, { vehicleNo: parsed.data.vehicle, at: parsed.data.at });

    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error('[fleet-custody]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
