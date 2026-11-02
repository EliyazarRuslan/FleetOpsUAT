import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { TENANT } from '@/lib/tenant';
import { AiProviderCallError, runGeneralChat } from '@/server/chatLlm';
import { resolveAiTarget } from '@/server/ai/providerResolver';

/**
 * Assistant "General" tab: plain conversation for writing, summaries and
 * general questions. No tools and no FleetOps data reach the model; the
 * FleetOps tab (/api/chat) keeps its own provider and tools.
 */

const RATE_LIMIT = { max: 20, windowMs: 60_000 } as const;

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

function buildSystemPrompt(): string {
  const sgDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' });
  return `You are the General assistant for ${TENANT.tradingName} staff, shown in the General tab of the FleetOps assistant.
Help with writing, rewording, summarising, explaining, translating and general questions.
You have NO access to FleetOps data: no jobs, breakdowns, vehicles, plates, customers, staff, bills or any company records, and no tools. Never claim to have looked anything up, and never invent company data, plates, names or numbers. If the user asks about live FleetOps data, say you cannot see it here and that the FleetOps tab of this assistant can answer it.
Keep answers short and in plain English unless the user asks for more. Use SGD for currency.
PLAIN TEXT ONLY: no markdown, no asterisks, no headers. Use simple dashes for lists.
Do not give legal, medical, or financial advice.
Today's date is ${sgDate} (Asia/Singapore).`;
}

const json = (status: number, error: string, headers?: Record<string, string>) =>
  NextResponse.json({ success: false, error }, { status, headers });

export async function POST(request: NextRequest) {
  try {
    // Login-only, exactly like /api/chat: the assistant is global to the
    // dashboard for every authenticated role, not a module surface.
    const user = await getUserFromRequest(request);
    if (!user) throw new AuthError('Not authenticated', 401);

    const limit = await checkRateLimit(`ai-general:user:${user.userId}`, RATE_LIMIT);
    if (!limit.allowed) {
      return json(429, 'Too many messages. Try again shortly.', {
        'Retry-After': String(Math.ceil(limit.resetIn / 1000)),
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return json(400, 'Invalid request body');

    const resolved = await resolveAiTarget('general_chat');
    if (resolved.kind === 'unconfigured') return json(503, 'The General assistant is not configured.');
    if (resolved.kind === 'assignment-error') {
      // An explicit assignment that cannot be used never falls back to env.
      // The detail (host, env var) stays in the server log.
      const name = resolved.providerName ? ` "${resolved.providerName}"` : '';
      return json(503, `The General tab's AI provider${name} cannot be used right now. Ask an administrator to check Settings → AI Providers.`);
    }

    const { reply, usage } = await runGeneralChat(
      { system: buildSystemPrompt(), messages: parsed.data.messages },
      resolved.target,
    );
    return NextResponse.json({ success: true, data: { reply, usage } });
  } catch (error) {
    if (error instanceof AuthError) return json(error.status, error.message);
    if (error instanceof AiProviderCallError) {
      // Already logged (redacted) by chatLlm; no retry against env or another provider.
      return json(502, error.message);
    }
    console.error('[ai-general] Error:', error);
    return json(500, 'The General assistant failed. Try again.');
  }
}
