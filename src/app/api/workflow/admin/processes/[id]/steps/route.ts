import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import {
  getProcessById,
  listSteps,
  createStep,
  getStep,
} from '@/server/workflow/repository';
import type { ApiResponse, WorkflowStep } from '@/server/workflow';

/**
 * Steps of a workflow process (Settings → Workflow).
 *
 * GET  — list the steps of a process (ordered by sequence).
 * POST — create a step. super_admin only.
 */

const ASSIGNEE_TYPES = ['PERSON', 'ROLE', 'GROUP'] as const;
const STEP_TYPES = ['START', 'APPROVAL', 'TERMINAL'] as const;
const TERMINAL_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;

const createSchema = z.object({
  stepKey: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_]+$/, 'stepKey may contain only letters, digits and underscores'),
  name: z.string().trim().min(1).max(120),
  sequence: z.number().int().nonnegative(),
  stepType: z.enum(STEP_TYPES).optional(),
  requiresApproval: z.boolean().optional(),
  assigneeType: z.enum(ASSIGNEE_TYPES).nullable().optional(),
  assigneeRef: z.string().trim().max(100).nullable().optional(),
  onApproveStepKey: z.string().trim().max(40).nullable().optional(),
  onRejectStepKey: z.string().trim().max(40).nullable().optional(),
  terminalStatus: z.enum(TERMINAL_STATUSES).nullable().optional(),
});

export async function GET(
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

    const process = await getProcessById(processId);
    if (!process) {
      return NextResponse.json({ success: false, error: 'Process not found' }, { status: 404 });
    }

    const steps = await listSteps(processId);
    const body: ApiResponse<WorkflowStep[]> = { success: true, data: steps };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/processes/[id]/steps GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load steps' }, { status: 500 });
  }
}

export async function POST(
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
    const parsed = createSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const process = await getProcessById(processId);
    if (!process) {
      return NextResponse.json({ success: false, error: 'Process not found' }, { status: 404 });
    }

    const duplicate = await getStep(processId, parsed.data.stepKey);
    if (duplicate) {
      return NextResponse.json(
        { success: false, error: 'A step with that key already exists in this process' },
        { status: 409 },
      );
    }

    const created = await createStep({
      processId,
      stepKey: parsed.data.stepKey,
      name: parsed.data.name,
      sequence: parsed.data.sequence,
      stepType: parsed.data.stepType,
      requiresApproval: parsed.data.requiresApproval,
      assigneeType: parsed.data.assigneeType,
      assigneeRef: parsed.data.assigneeRef,
      onApproveStepKey: parsed.data.onApproveStepKey,
      onRejectStepKey: parsed.data.onRejectStepKey,
      terminalStatus: parsed.data.terminalStatus,
    });

    const body: ApiResponse<WorkflowStep> = { success: true, data: created };
    return NextResponse.json(body, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/processes/[id]/steps POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create step' }, { status: 500 });
  }
}
