import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
import { mutationSchema } from '@/lib/maintenance/validation';
import { getMaintenanceDetail } from '@/server/maintenance/repository';
import { mutateMaintenance } from '@/server/maintenance/mutations';
import { maintenanceErrorResponse } from '@/server/maintenance/http';
type Context = { params: Promise<{ vehicleId: string }> };
const vehicleIdSchema = z.string().min(1).max(100);
export async function GET(request: NextRequest, context: Context) {
  try {
    await requireModuleView(request, 'maintenance', { legacyRoles: [] });
    const id = vehicleIdSchema.parse((await context.params).vehicleId);
    return NextResponse.json({ success: true, data: await getMaintenanceDetail(id) });
  } catch (error) {
    return maintenanceErrorResponse(error);
  }
}
export async function POST(request: NextRequest, context: Context) {
  try {
    await requireModuleView(request, 'maintenance', { legacyRoles: [] });
    const id = vehicleIdSchema.parse((await context.params).vehicleId);
    const mutation = mutationSchema.parse(await request.json());
    const user = await requireModuleAction(request, 'maintenance', mutation.action, {
      legacyRoles: [],
    });
    await mutateMaintenance(id, user.userId, mutation);
    return NextResponse.json({ success: true });
  } catch (error) {
    return maintenanceErrorResponse(error);
  }
}
