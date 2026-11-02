import { NextResponse, type NextRequest } from 'next/server';
import { createProvider, getAdminView } from '@/server/ai/providerAdmin';
import {
  errorResponse,
  outcomeResponse,
  probeRateLimited,
  readJson,
  requireAiProvidersAdmin,
} from '@/server/ai/adminHttp';
import { providerSchema } from './schemas';

/**
 * Settings → AI Providers.
 * GET  — providers (key hint only), usage assignments and server key status.
 * POST — test-and-save a new provider (nothing is stored unless the probe passes).
 */
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    await requireAiProvidersAdmin(request);
    return NextResponse.json({ success: true, data: await getAdminView() });
  } catch (error) {
    return errorResponse(error, 'GET', 'Failed to load AI providers');
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAiProvidersAdmin(request);
    const input = providerSchema.parse(await readJson(request));
    const limited = await probeRateLimited(user);
    if (limited) return limited;
    return outcomeResponse(await createProvider(input, user));
  } catch (error) {
    return errorResponse(error, 'POST', 'Failed to save AI provider');
  }
}
