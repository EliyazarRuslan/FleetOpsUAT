import type { NextRequest } from 'next/server';
import type { CostPatchRaw } from '@/lib/accidents/costs';
import { deleteCost, updateCost } from '@/server/accidents/costs';
import { assertCostOnCase } from '@/server/accidents/web/costLines';
import { assertServerId, jsonBody, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';

/**
 * PATCH  /api/accidents/incidents/[id]/costs/[costId] — change a line (any subset of its fields).
 * DELETE /api/accidents/incidents/[id]/costs/[costId] — remove it (soft; audited).
 * The line must belong to the case in the URL (else 404). Needs accidents:edit-costs.
 */
type Params = { params: Promise<{ id: string; costId: string }> };

async function ownedLine(params: Params['params']): Promise<string> {
  const { id, costId } = await params;
  assertServerId(id, costId);
  await assertCostOnCase(id, costId);
  return costId;
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'cost-edit', 'edit-costs', async (user) => {
    const costId = await ownedLine(params);
    await updateCost(costId, (await jsonBody(request)) as CostPatchRaw, staffActor(user));
    return ok({ id: costId });
  });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'cost-remove', 'edit-costs', async (user) => {
    const costId = await ownedLine(params);
    await deleteCost(costId, staffActor(user));
    return ok({ id: costId });
  });
}
