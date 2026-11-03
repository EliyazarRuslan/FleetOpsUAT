import type { NextRequest } from 'next/server';
import { incidentQuerySchema } from '@/lib/accidents/incidentList';
import { caseCreateSchema } from '@/lib/accidents/schemas';
import { createCase } from '@/server/accidents/cases';
import { listIncidents } from '@/server/accidents/web/incidents';
import { fail, jsonBody, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';

/**
 * GET  /api/accidents/incidents — the Incidents register (incident cases only):
 *      ?status (or OPEN) &severity &claimStatus &from &to (yyyy-mm-dd, accident date) &q (plate / incident no.) &page.
 * POST /api/accidents/incidents — open an incident case from the office:
 *      { vehicleNo, severity?, accidentAt?, rentalAgreementNo?, driverName?, customerId?, description? }.
 *      Needs accidents:report-create (the office SAS path starts here).
 * 404 while ACCIDENT_SAS_ENABLED is off or the schema is missing.
 */
export async function GET(request: NextRequest) {
  return staffAccidentRoute(request, 'incidents', null, async () => {
    const parsed = incidentQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Invalid filters', { code: 'INVALID' });
    return ok(await listIncidents(parsed.data));
  });
}

export async function POST(request: NextRequest) {
  return staffAccidentRoute(request, 'incident-create', 'report-create', async (user) => {
    const parsed = caseCreateSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Invalid case', { code: 'INVALID' });
    return ok(await createCase(parsed.data, staffActor(user)), 201);
  });
}
