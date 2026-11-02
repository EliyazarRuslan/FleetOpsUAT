import { NextRequest, NextResponse } from 'next/server';
import { getMaxPool } from '@/lib/maxdb';
import { getReadPool } from '@/lib/db';
import { fetchGbcrFleetSummary } from '@/lib/fleet-stats';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { checkRateLimit } from '@/lib/rate-limit';
import type { Role } from '@/types/auth';
import { z } from 'zod';
import { AiProviderCallError, streamInsightDeltas } from '@/server/chatLlm';
import { resolveAiTarget } from '@/server/ai/providerResolver';

import { TENANT } from '@/lib/tenant';
const messageSchema = z.object({
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

const READ_ROLES: Role[] = ['super_admin', 'branch_manager'];

async function getFleetContext(): Promise<string> {
  try {
    const pool = await getMaxPool();
    const stats = await fetchGbcrFleetSummary(pool);
    return `Current GBCR fleet (live Maximo): ${stats.total} total eligible vehicles. ${stats.hiredOut} hired out, ${stats.notReady} not ready, ${stats.idle} idle, ${stats.booked} booked. Utilization: ${stats.utilizationRate.toFixed(1)}%.`;
  } catch (err) {
    console.error('[ai chat] live Maximo context failed, using fleet-listing mirror:', err);
  }
  // Fallback: nightly fc_fleet_listing mirror (customer-name proxy).
  try {
    const pool = await getReadPool();
    const r = await pool.request().query(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN customer_name IS NOT NULL AND customer_name <> '' AND UPPER(customer_name) <> 'IDLE' THEN 1 ELSE 0 END) AS assigned
      FROM fc_fleet_listing
    `);
    const row = r.recordset[0] ?? {};
    const total = Number(row.total || 0);
    const assigned = Number(row.assigned || 0);
    const pct = total > 0 ? ((assigned / total) * 100).toFixed(1) : '0';
    return `Current GBCR fleet (nightly mirror): ${total} vehicles, ${assigned} with customers (~${pct}% utilization proxy). Live Maximo detail unavailable right now.`;
  } catch (err) {
    console.error('[ai chat] mirror fleet context failed:', err);
    return 'Fleet data unavailable.';
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireModuleAction(req, 'ai-insights', 'chat', { legacyRoles: READ_ROLES });

    const rl = await checkRateLimit(`ai-chat:${user.userId}`);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.resetIn / 1000)) } },
      );
    }

    const resolved = await resolveAiTarget('insights_chat');
    if (resolved.kind === 'unconfigured') {
      return NextResponse.json(
        { success: false, error: 'AI chat is not configured. Ask an administrator to set up Settings → AI Providers.' },
        { status: 503 },
      );
    }
    if (resolved.kind === 'assignment-error') {
      // An explicit assignment that cannot be used never falls back to env.
      const name = resolved.providerName ? ` "${resolved.providerName}"` : '';
      return NextResponse.json(
        {
          success: false,
          error: `The AI Insights chat provider${name} cannot be used: ${resolved.problem} Ask an administrator to check Settings → AI Providers.`,
        },
        { status: 503 },
      );
    }
    const target = resolved.target;

    const body = await req.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const messages = parsed.data.messages;
    const fleetContext = await getFleetContext();

    const systemPrompt = `You are an AI assistant for ${TENANT.tradingName} (${TENANT.code}) fleet management platform. You help with fleet analysis, booking optimization, maintenance planning, and cost reduction.

Live Fleet Data:
${fleetContext}

Provide concise, actionable insights. Use numbers and data when possible. Format with markdown.`;

    // Anthropic separates the system prompt from the turn list — fold any
    // client-sent system messages into it and keep only user/assistant turns.
    const extraSystem = messages.flatMap((m) => (m.role === 'system' ? [m.content] : []));
    const turns = messages
      .filter((m): m is { role: 'user' | 'assistant'; content: string } => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const text of streamInsightDeltas(
            { system: [systemPrompt, ...extraSystem].join('\n\n'), turns },
            target,
          )) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: text })}\n\n`));
          }
        } catch (streamErr) {
          // Surface the failure instead of ending with an empty/truncated reply.
          const message = streamErr instanceof AiProviderCallError
            ? streamErr.message
            : 'The AI service failed while answering. Try again in a moment.';
          if (!(streamErr instanceof AiProviderCallError)) {
            console.error('[ai chat] stream failed mid-flight:', streamErr);
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: message })}\n\n`));
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });

    return new Response(readable, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' },
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('AI Chat error:', error);
    return new Response(JSON.stringify({ error: 'AI service unavailable' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
