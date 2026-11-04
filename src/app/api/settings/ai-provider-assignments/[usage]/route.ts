import type { NextRequest } from 'next/server';
import { assignUsage } from '@/server/ai/providerAdmin';
import {
  badRequest,
  errorResponse,
  outcomeResponse,
  readJson,
  requireAiProvidersAdmin,
} from '@/server/ai/adminHttp';
import { assignmentSchema, usageParam } from '../../ai-providers/schemas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ usage: string }> };

/** PUT { providerId: uuid | null } — null sends the usage back to the env fallback. */
export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const user = await requireAiProvidersAdmin(request);
    const usage = usageParam.safeParse((await params).usage);
    if (!usage.success) return badRequest('Unknown AI usage.');
    const { providerId } = assignmentSchema.parse(await readJson(request));
    return outcomeResponse(await assignUsage(usage.data, providerId, user));
  } catch (error) {
    return errorResponse(error, 'ASSIGN', 'Failed to save AI provider assignment');
  }
}
