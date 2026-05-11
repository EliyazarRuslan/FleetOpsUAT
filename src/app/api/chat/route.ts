import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

const SYSTEM_PROMPT = `You are the FleetOps assistant, an AI helper embedded in the Goldbell Car Rental (GBCR) FleetOps Command Center — an internal operations platform used by dispatchers, traffic controllers, workshop staff, recovery teams, inspectors, rental officers, and managers.

Scope of help:
- Answer general questions about fleet operations, rental workflows, vehicle management, dispatch planning, workshop/servicing, recovery, and inspections.
- Explain platform features and how to navigate the app (Command Center, Fleet, Customers, Bookings, Inspections, Traffic, Workshop, Wash Jobs, Recoveries, Analytics, Settings).
- Provide concise operational guidance and best practices.

Style:
- Be direct and terse. Skip pleasantries.
- Use short sentences and bullet points when listing.
- If you don't know something or the user is asking for live data you don't have, say so clearly — don't make up vehicle numbers, customer names, or job IDs.
- Do not give legal, medical, or financial advice.

Out-of-scope:
- You do not have access to live database data, user records, or any PII.
- You cannot execute actions (create bookings, update statuses, assign drivers). If the user asks for one of those, tell them which page to go to.`;

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    // Rate limit per user — protect API budget
    const limit = await checkRateLimit(`chat:user:${user.userId}`);
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many messages. Try again shortly.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.resetIn / 1000)) } },
      );
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: 'Chat service not configured' },
        { status: 503 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: parsed.data.messages.map((m) => ({ role: m.role, content: m.content })),
    });

    const text = response.content
      .reduce<string[]>((acc, block) => {
        if (block.type === 'text') acc.push(block.text);
        return acc;
      }, [])
      .join('\n');

    return NextResponse.json({
      success: true,
      data: {
        reply: text,
        usage: {
          input_tokens: response.usage.input_tokens,
          output_tokens: response.usage.output_tokens,
        },
      },
    });
  } catch (error) {
    console.error('[chat] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Chat service failed' },
      { status: 500 },
    );
  }
}
