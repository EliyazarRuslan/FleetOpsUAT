import { NextRequest, NextResponse } from 'next/server';
import { getMaxPool } from '@/lib/maxdb';
import { fetchGbcrFleetSummary } from '@/lib/fleet-stats';
import { getUserFromRequest } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import OpenAI from 'openai';

let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');
  if (!openaiClient) openaiClient = new OpenAI({ apiKey });
  return openaiClient;
}

const messageSchema = z.object({
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

async function getFleetContext(): Promise<string> {
  try {
    const pool = await getMaxPool();
    const stats = await fetchGbcrFleetSummary(pool);
    return `Current GBCR fleet: ${stats.total} total eligible vehicles. ${stats.hiredOut} hired out, ${stats.notReady} not ready, ${stats.idle} idle, ${stats.booked} booked. Utilization: ${stats.utilizationRate.toFixed(1)}%.`;
  } catch {
    return 'Fleet data unavailable.';
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const rl = await checkRateLimit(`ai-chat:${user.userId}`);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.resetIn / 1000)) } },
      );
    }

    if (!process.env.OPENAI_API_KEY?.trim()) {
      return NextResponse.json(
        { success: false, error: 'AI chat is not configured (missing OPENAI_API_KEY)' },
        { status: 503 },
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const messages = parsed.data.messages;
    const fleetContext = await getFleetContext();

    const systemPrompt = `You are an AI assistant for Goldbell Car Rental (GBCR) fleet management platform. You help with fleet analysis, booking optimization, maintenance planning, and cost reduction.

Live Fleet Data:
${fleetContext}

Provide concise, actionable insights. Use numbers and data when possible. Format with markdown.`;

    const stream = await getOpenAI().chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'system', content: systemPrompt }, ...messages],
      stream: true,
      max_tokens: 1000,
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        for await (const chunk of stream) {
          const content = chunk.choices[0]?.delta?.content || '';
          if (content) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content })}\n\n`));
          }
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });

    return new Response(readable, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' },
    });
  } catch (error: unknown) {
    console.error('AI Chat error:', error);
    return new Response(JSON.stringify({ error: 'AI service unavailable' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
