import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { updateStep, deleteStep } from '@/server/workflow/repository';
import type { ApiResponse, WorkflowStep } from '@/server/workflow';

/**
 * Edit / delete a single workflow step (Settings → Workflow).
 *
 * PATCH  — edit assignee_type/ref, sequence, routing (on_approve/on_reject), etc.
 * DELETE — remove the step. super_admin only.
 */

const ASSIGNEE_TYPES = ['PERSON', 'ROLE', 'GROUP'] as const;
const STEP_TYPES = ['START', 'APPROVAL', 'TERMINAL'] as const;
const TERMINAL_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    sequence: z.number().int().nonnegative().optional(),
    stepType: z.enum(STEP_TYPES).optional(),
    requiresApproval: z.boolean().optional(),
    assigneeType: z.enum(ASSIGNEE_TYPES).nullable().optional(),
    assigneeRef: z.string().trim().max(100).nullable().optional(),
    onApproveStepKey: z.string().trim().max(40).nullable().optional(),
    onRejectStepKey: z.string().trim().max(40).nullable().optional(),
    terminalStatus: z.enum(TERMINAL_STATUSES).nullable().optional(),
    slaMinutes: z.number().int().positive().nullable().optional(),
    escalateToType: z.enum(ASSIGNEE_TYPES).nullable().optional(),
    escalateToRef: z.string().trim().max(100).nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'No fields to update' })
  // A PERSON escalation target must be a numeric user id — a non-numeric ref
  // makes the escalation sweep skip the step forever (see escalation.ts).
  .refine((d) => d.escalateToType !== 'PERSON' || /^\d+$/.test(d.escalateToRef ?? ''), {
    message: 'escalateToRef must be a numeric user id when escalateToType is PERSON',
  });

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const stepId = parseInt(id, 10);
    if (!Number.isFinite(stepId)) {
      return NextResponse.json({ success: false, error: 'Invalid step id' }, { status: 400 });
    }

    const json = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const updated = await updateStep(stepId, {
      name: parsed.data.name,
      sequence: parsed.data.sequence,
      stepType: parsed.data.stepType,
      requiresApproval: parsed.data.requiresApproval,
      assigneeType: parsed.data.assigneeType,
      assigneeRef: parsed.data.assigneeRef,
      onApproveStepKey: parsed.data.onApproveStepKey,
      onRejectStepKey: parsed.data.onRejectStepKey,
      terminalStatus: parsed.data.terminalStatus,
      slaMinutes: parsed.data.slaMinutes,
      escalateToType: parsed.data.escalateToType,
      escalateToRef: parsed.data.escalateToRef,
    });
    if (!updated) {
      return NextResponse.json({ success: false, error: 'Step not found' }, { status: 404 });
    }

    const body: ApiResponse<WorkflowStep> = { success: true, data: updated };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/steps/[id] PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update step' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const stepId = parseInt(id, 10);
    if (!Number.isFinite(stepId)) {
      return NextResponse.json({ success: false, error: 'Invalid step id' }, { status: 400 });
    }

    const removed = await deleteStep(stepId);
    if (!removed) {
      return NextResponse.json({ success: false, error: 'Step not found' }, { status: 404 });
    }

    const body: ApiResponse<{ id: number }> = { success: true, data: { id: stepId } };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/steps/[id] DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to delete step' }, { status: 500 });
  }
}
