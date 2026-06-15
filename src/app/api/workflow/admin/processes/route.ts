import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import {
  listProcesses,
  createProcess,
  getProcessByKey,
} from '@/server/workflow/repository';
import type { ApiResponse, WorkflowProcess } from '@/server/workflow';

/**
 * Workflow process admin (Settings → Workflow).
 *
 * GET  — list every process (Process/Description/Object/Revision/Enabled/Active).
 * POST — create a new process definition.
 *
 * super_admin only.
 */

const OBJECT_TYPES = ['QUOTATION', 'DETAILING_REOPEN', 'USER_REGISTRATION'] as const;

const createSchema = z.object({
  processKey: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_]+$/, 'processKey may contain only letters, digits and underscores'),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  objectType: z.enum(OBJECT_TYPES),
  revision: z.number().int().positive().optional(),
  enabled: z.boolean().optional(),
  active: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    const processes = await listProcesses();
    const body: ApiResponse<WorkflowProcess[]> = { success: true, data: processes };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/processes GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load processes' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const json = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const existing = await getProcessByKey(parsed.data.processKey);
    if (existing) {
      return NextResponse.json(
        { success: false, error: 'A process with that key already exists' },
        { status: 409 },
      );
    }

    const created = await createProcess({
      processKey: parsed.data.processKey,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      objectType: parsed.data.objectType,
      revision: parsed.data.revision,
      enabled: parsed.data.enabled,
      active: parsed.data.active,
    });

    const body: ApiResponse<WorkflowProcess> = { success: true, data: created };
    return NextResponse.json(body, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/processes POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create process' }, { status: 500 });
  }
}
