import type { NextRequest } from 'next/server';
import { retestProvider } from '@/server/ai/providerAdmin';
import {
  badRequest,
  errorResponse,
  outcomeResponse,
  probeRateLimited,
  requireAiProvidersAdmin,
} from '@/server/ai/adminHttp';
import { idParam } from '../../schemas';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** POST — re-run the synthetic connection test with the stored key. */
export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const user = await requireAiProvidersAdmin(request);
    const id = idParam.safeParse((await params).id);
    if (!id.success) return badRequest('Invalid provider id.');
    const limited = await probeRateLimited(user);
    if (limited) return limited;
    return outcomeResponse(await retestProvider(id.data, user));
  } catch (error) {
    return errorResponse(error, 'TEST', 'Failed to test AI provider');
  }
}
