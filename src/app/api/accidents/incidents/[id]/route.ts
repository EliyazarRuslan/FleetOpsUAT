import type { NextRequest } from 'next/server';
import { updateIncidentCase } from '@/server/accidents/web/caseDetail';
import { incidentDetail } from '@/server/accidents/web/detail';
import { assertServerId, jsonBody, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';

/**
 * GET   /api/accidents/incidents/[id] — the case drawer: case, statements
 *       (NRICs masked), cost lines + totals (legacy excess lines read-only),
 *       attachments (handles) and the event timeline. Legacy rows are 404.
 * PATCH /api/accidents/incidents/[id] — office edits (summary, typed timeline,
 *       insurance & claim, repair): only the keys in lib/accidents/casePatch.ts,
 *       '' clears. Each changed field writes a FIELD event. Needs accidents:set-status
 *       (the case-management grant); status itself moves through ./status.
 */
type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'incident', null, async () => {
    const { id } = await params;
    assertServerId(id);
    return ok(await incidentDetail(id));
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'incident-edit', 'set-status', async (user) => {
    const { id } = await params;
    assertServerId(id);
    const changed = await updateIncidentCase(id, await jsonBody(request), staffActor(user));
    return ok({ id, changed });
  });
}
