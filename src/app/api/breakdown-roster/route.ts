/**
 * GET /api/breakdown-roster?from&to — roster rows for a date window (≤ 62
 * days) plus the SRT crew and the public holidays inside it. The Roster tab
 * renders one row per calendar date from this payload.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleView } from '@/server/accessControl';
import { listDays } from '@/server/breakdownRoster/days';
import { loadCrew } from '@/server/breakdownRoster/crew';
import { loadHolidaySet } from '@/server/breakdownRoster/holidays';
import { MODULE, VIEW_ROLES, fail, invalid, isoDate, ok } from './_shared';

const MAX_SPAN_DAYS = 62;
const DAY_MS = 86_400_000;

const querySchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((q) => q.from <= q.to, { message: 'from must be on or before to' })
  .refine((q) => (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / DAY_MS < MAX_SPAN_DAYS, {
    message: `Window may span at most ${MAX_SPAN_DAYS} days`,
  });

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, MODULE, { legacyRoles: VIEW_ROLES });
    const sp = new URL(request.url).searchParams;
    const parsed = querySchema.safeParse({ from: sp.get('from'), to: sp.get('to') });
    if (!parsed.success) return invalid(parsed.error);
    const { from, to } = parsed.data;

    const [days, crew, holidaySet] = await Promise.all([listDays(from, to), loadCrew(), loadHolidaySet(from, to)]);
    return ok({ days, crew, holidays: [...holidaySet].sort() });
  } catch (err) {
    return fail('GET', err);
  }
}
