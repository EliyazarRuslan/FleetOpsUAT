/**
 * GET /api/breakdown-roster/rates          — the rate card (view)
 * PUT /api/breakdown-roster/rates { rates } — replace the whole card
 *                                            (action `manage-rates`, sensitive)
 * Amounts are DECIMAL(12,2) SGD on the wire as plain numbers.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleAction, requireModuleView } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { pushTimesheetUpdated } from '@/server/events';
import { listRates, replaceRates } from '@/server/breakdownRoster/rates';
import { DAY_TYPES } from '@/lib/breakdownRoster/types';
import { monthSg } from '@/lib/sgTime';
import { MODULE, RATES_ROLES, VIEW_ROLES, crewUserId, fail, invalid, isoDate, ok } from '../_shared';

const MAX_RATES = 200;

const rateInput = z
  .object({
    id: z.number().int().positive().optional(),
    slot: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    dayType: z.enum(DAY_TYPES as [string, ...string[]]).pipe(z.enum(['WEEKDAY', 'SAT', 'SUNPH'])),
    amount: z.number().nonnegative().multipleOf(0.01, 'Amount must have at most 2 decimals'),
    effectiveFrom: isoDate,
    effectiveTo: isoDate.nullable(),
    userId: crewUserId.nullable(),
    note: z.string().trim().max(200).nullable(),
  })
  .refine((r) => r.effectiveTo == null || r.effectiveTo >= r.effectiveFrom, {
    message: 'effectiveTo must be on or after effectiveFrom',
  });

const bodySchema = z.object({ rates: z.array(rateInput).max(MAX_RATES) });

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, MODULE, { legacyRoles: VIEW_ROLES });
    return ok(await listRates());
  } catch (err) {
    return fail('rates GET', err);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, MODULE, 'manage-rates', { legacyRoles: RATES_ROLES });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error);
    const rates = parsed.data.rates.map((r) => ({ ...r, note: r.note || null }));

    const before = await listRates();
    const { written } = await replaceRates(rates, user.userId);
    await logActionAudit(user, {
      action: 'UPDATE',
      module: MODULE,
      recordTable: 'fc_breakdown_roster_rates',
      recordId: 'rate-card',
      oldValue: JSON.stringify(before),
      newValue: JSON.stringify(rates),
      summary: `Rate card replaced: ${written} rate(s)`,
    });
    // The card has no month of its own; the open time record is (almost
    // always) the current one, and clients refresh every month regardless.
    pushTimesheetUpdated({ email: null, month: monthSg() });
    return ok({ written });
  } catch (err) {
    return fail('rates PUT', err);
  }
}
