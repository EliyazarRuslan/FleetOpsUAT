import type { NextRequest } from 'next/server';
import { deleteProvider, updateProviderById } from '@/server/ai/providerAdmin';
import {
  badRequest,
  errorResponse,
  outcomeResponse,
  probeRateLimited,
  readJson,
  requireAiProvidersAdmin,
} from '@/server/ai/adminHttp';
import { idParam, updateProviderSchema } from '../schemas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** PUT — test-and-save an edit. A blank apiKey keeps the stored key unless the endpoint or type changed. */
export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const user = await requireAiProvidersAdmin(request);
    const id = idParam.safeParse((await params).id);
    if (!id.success) return badRequest('Invalid provider id.');
    const input = updateProviderSchema.parse(await readJson(request));
    const limited = await probeRateLimited(user);
    if (limited) return limited;
    return outcomeResponse(await updateProviderById(id.data, input, user));
  } catch (error) {
    return errorResponse(error, 'PUT', 'Failed to save AI provider');
  }
}

/** DELETE — refused (409) while the provider is assigned to a chat. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const user = await requireAiProvidersAdmin(request);
    const id = idParam.safeParse((await params).id);
    if (!id.success) return badRequest('Invalid provider id.');
    return outcomeResponse(await deleteProvider(id.data, user));
  } catch (error) {
    return errorResponse(error, 'DELETE', 'Failed to delete AI provider');
  }
}
