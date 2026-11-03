import type { NextRequest } from 'next/server';
import type { CostInputRaw } from '@/lib/accidents/costs';
import { addCost } from '@/server/accidents/costs';
import { incidentHeader } from '@/server/accidents/web/caseDetail';
import { assertServerId, jsonBody, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';

/**
 * POST /api/accidents/incidents/[id]/costs — { costType, claimType, payer, amount, invoiceNo?, note? }.
 * Amount is SGD with at most 2 decimals (DECIMAL(12,2), never cents). Writes a
 * COST event. Needs accidents:edit-costs.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return staffAccidentRoute(request, 'cost-add', 'edit-costs', async (user) => {
    const { id } = await params;
    assertServerId(id);
    await incidentHeader(id);
    return ok(await addCost(id, (await jsonBody(request)) as CostInputRaw, staffActor(user)), 201);
  });
}
