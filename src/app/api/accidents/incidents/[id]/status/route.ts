import type { NextRequest } from 'next/server';
import { statusChangeSchema } from '@/lib/accidents/schemas';
import { transitionStatus } from '@/server/accidents/cases';
import { assertServerId, fail, jsonBody, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';

/**
 * POST /api/accidents/incidents/[id]/status — { to, note? }. Moves an incident
 * case along REPORTED → TOWED → IN_WORKSHOP → UNDER_REPAIR → QC → CLOSED (plus
 * the corrections in lib/accidents/vocabulary.ts). The store enforces the
 * transition (409 BAD_TRANSITION), writes the matching legacy section so the
 * registers agree, and a STATUS event. Needs accidents:set-status.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return staffAccidentRoute(request, 'incident-status', 'set-status', async (user) => {
    const { id } = await params;
    assertServerId(id);
    const parsed = statusChangeSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Pick the next status', { code: 'INVALID' });
    return ok(await transitionStatus(id, parsed.data, staffActor(user)));
  });
}
