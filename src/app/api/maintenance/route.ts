import { NextRequest, NextResponse } from 'next/server';
import { requireModuleView } from '@/server/accessControl';
import { listQuerySchema } from '@/lib/maintenance/validation';
import { listMaintenance } from '@/server/maintenance/repository';
import { maintenanceErrorResponse } from '@/server/maintenance/http';
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'maintenance', { legacyRoles: [] });
    const query = listQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return NextResponse.json({ success: true, ...(await listMaintenance(query)) });
  } catch (error) {
    return maintenanceErrorResponse(error);
  }
}
