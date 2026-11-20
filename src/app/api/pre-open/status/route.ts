/**
 * GET /api/pre-open/status?plate=SBA1234A[&jobId=…] — the pre-open delivery-guard verdict
 * for one plate, for UI hints next to a handover (spec 2026-11-02 §7, plan
 * Task 4.9). Returns the state (kind, check id, ref, status) and the
 * enforcement mode once the state is not clear; no prep or QC detail. `jobId`
 * (optional) is the Open Rentals job the hint sits on — verified server-side
 * against the plate before it counts, like the check-out's own job key.
 *
 * Any signed-in staff who can book a vehicle out (mayBookVehicles) or view the
 * pre-open module. 404 while the flag is off or the schema is missing — the flag
 * is read first, so with it off no pool is opened.
 */
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { PREOPEN_VIEW_ROLES } from '@/lib/preopen/permissions';
import { checkRateLimit } from '@/lib/rate-limit';
import { parseVehiclePlate } from '@/lib/vehiclePlate';
import { canViewModuleFor } from '@/server/accessControl';
import { mayBookVehicles } from '@/server/bookingAccess';
import { preOpenStatus } from '@/server/preopen/guard';
import { PREOPEN_MODULE, errorResponse, fail, ok, preopenSurfaceOn } from '@/server/preopen/http';
import { rolesOf, type AuthUser } from '@/types/auth';

/** Same bounds as the check-out's `preOpenJobId`. */
const jobIdSchema = z.string().trim().min(1).max(100);

const LOOKUP_RULE = { max: 120, windowMs: 60_000 };

async function mayLookUp(user: AuthUser): Promise<boolean> {
  if (await mayBookVehicles(rolesOf(user))) return true;
  return canViewModuleFor(user, PREOPEN_MODULE, { legacyRoles: ['super_admin', ...PREOPEN_VIEW_ROLES] });
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return fail(401, 'Not authenticated');
    if (!(await preopenSurfaceOn())) return fail(404, 'Not found');
    if (!(await mayLookUp(user))) return fail(403, 'Insufficient permissions');
    const limit = await checkRateLimit(`preopen-status:${user.userId}`, LOOKUP_RULE);
    if (!limit.allowed) return fail(429, 'Too many requests — try again shortly', { code: 'RATE_LIMITED' });

    const plate = parseVehiclePlate(request.nextUrl.searchParams.get('plate'));
    if (!plate) return fail(400, 'Enter a valid vehicle plate');
    const rawJobId = request.nextUrl.searchParams.get('jobId');
    const jobId = rawJobId === null ? null : jobIdSchema.safeParse(rawJobId);
    if (jobId && !jobId.success) return fail(400, 'Invalid job id');
    const status = await preOpenStatus(plate, jobId?.data ?? null);
    if (!status) return fail(404, 'Not found');
    return ok(status);
  } catch (error) {
    return errorResponse(error, 'status lookup');
  }
}
