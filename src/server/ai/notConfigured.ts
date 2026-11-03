/**
 * The "no AI provider" reply shared by the chat routes. The text never names
 * env vars, hosts or keys; only users who can manage AI providers are pointed
 * at Settings → AI Providers (`canConfigure`), everyone else is told to ask an
 * administrator. A broken assignment is a different error and keeps its own 503.
 */
import { NextResponse } from 'next/server';
import type { AuthUser } from '@/types/auth';
import { canConfigureAiProviders } from './aiProvidersAccess';

export const AI_NOT_CONFIGURED_CODE = 'ai_not_configured';

export type AiChatSurface = 'fleetops' | 'general' | 'insights';

const SURFACE_COPY: Record<AiChatSurface, { target: string; notReady: string }> = {
  fleetops: { target: 'the FleetOps tab', notReady: 'The FleetOps assistant' },
  general: { target: 'the General tab', notReady: 'The General assistant' },
  insights: { target: 'AI Insights chat', notReady: 'AI Insights chat' },
};

export function aiNotConfiguredMessage(surface: AiChatSurface, canConfigure: boolean): string {
  const copy = SURFACE_COPY[surface];
  return canConfigure
    ? `No AI provider is assigned to ${copy.target}. Set one in Settings → AI Providers.`
    : `${copy.notReady} isn't set up yet. Please ask an administrator.`;
}

export async function aiNotConfiguredResponse(user: AuthUser, surface: AiChatSurface): Promise<NextResponse> {
  const canConfigure = await canConfigureAiProviders(user);
  return NextResponse.json(
    {
      success: false,
      code: AI_NOT_CONFIGURED_CODE,
      canConfigure,
      error: aiNotConfiguredMessage(surface, canConfigure),
    },
    { status: 503 },
  );
}
