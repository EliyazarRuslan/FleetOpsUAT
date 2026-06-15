import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getProcessById, updateProcess } from '@/server/workflow/repository';
import type { ApiResponse, WorkflowProcess } from '@/server/workflow';

/**
 * Edit a workflow process (Settings → Workflow).
 *
 * PATCH — toggle enabled/active, edit name/description. super_admin only.
 */

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    enabled: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'No fields to update' });

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const processId = parseInt(id, 10);
    if (!Number.isFinite(processId)) {
      return NextResponse.json({ success: false, error: 'Invalid process id' }, { status: 400 });
    }

    const json = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const existing = await getProcessById(processId);
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Process not found' }, { status: 404 });
    }

    const updated = await updateProcess(processId, {
      name: parsed.data.name,
      description: parsed.data.description,
      enabled: parsed.data.enabled,
      active: parsed.data.active,
    });
    if (!updated) {
      return NextResponse.json({ success: false, error: 'Process not found' }, { status: 404 });
    }

    const body: ApiResponse<WorkflowProcess> = { success: true, data: updated };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/processes/[id] PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update process' }, { status: 500 });
  }
}
