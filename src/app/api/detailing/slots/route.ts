import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { canViewModule } from '@/server/fieldPermissions';
import { logActionAudit } from '@/server/audit';
import {
  getEffectiveSlotLimits,
  setSlotCapacity,
  isCapacitySlot,
  MIN_SLOT_CAPACITY,
  MAX_SLOT_CAPACITY,
} from '@/server/detailing/slotCapacity';

/** Traffic-editable planner slot capacity. The board guard, the planner UI and
 *  the slot-utilisation report all read the values this endpoint serves. */

/** GET — effective capacity per timed slot. Any Command Center viewer. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'detailing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view slot capacity' }, { status: 403 });
    }

    return NextResponse.json({ success: true, data: await getEffectiveSlotLimits() });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const patchSchema = z.object({
  slot: z.string().trim().min(1).max(10).refine(isCapacitySlot, 'Unknown slot — only timed lanes have a capacity'),
  capacity: z.number().int().min(MIN_SLOT_CAPACITY).max(MAX_SLOT_CAPACITY),
});

/** PATCH — retune one slot's capacity (Traffic / branch manager / super admin). */
export async function PATCH(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'detailing', 'manage-slots', {
      legacyRoles: ['super_admin', 'branch_manager', 'traffic_controller'],
    });

    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { slot, capacity } = parsed.data;

    const before = (await getEffectiveSlotLimits())[slot];
    await setSlotCapacity(slot, capacity);

    await logActionAudit(user, {
      action: 'UPDATE',
      module: 'detailing',
      recordTable: 'fc_slot_capacity',
      recordId: slot,
      fieldName: 'capacity',
      oldValue: before == null ? undefined : String(before),
      newValue: String(capacity),
      summary: `Slot ${slot} capacity ${before ?? '—'} → ${capacity}`,
    });

    return NextResponse.json({ success: true, data: await getEffectiveSlotLimits() });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
