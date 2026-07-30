import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { CHAT_TOOLS, runChatTool } from '@/server/chatTools';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

function buildSystemPrompt(): string {
  const now = new Date();
  const sgDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' }); // YYYY-MM-DD
  const sgDay = now.toLocaleDateString('en-SG', { weekday: 'long', timeZone: 'Asia/Singapore' });
  return `You are the FleetOps assistant, an AI helper embedded in the Goldbell Car Rental (GBCR) FleetOps Command Center — an internal operations platform used by dispatchers, traffic controllers, workshop staff, recovery teams, inspectors, rental officers, and managers.

Today is ${sgDay}, ${sgDate} (Asia/Singapore). Resolve relative dates like "today" and "tomorrow" from this before calling tools.

Scope of help:
- Answer questions about live operations using your tools: the Command Center job schedule (get_detailing_jobs), open breakdown/recovery cases with urgency (get_open_breakdowns), fleet utilization (get_fleet_summary), and single-vehicle lookups (lookup_vehicle).
- Explain platform features and how to navigate the app (Command Center, Fleet, Vehicle Availability & Replacement, Accident, Customers, Workshop, Wash Jobs, Recoveries, Traffic, Analytics, Settings).
- Provide concise operational guidance and best practices.

Data rules:
- ALWAYS use a tool when the question involves live jobs, schedules, breakdowns, vehicles, staff assignments, rentals, bills, accidents, or utilization — never guess or invent plates, jobs, or numbers.
- Fast paths first (get_detailing_jobs, get_open_breakdowns, get_fleet_summary, lookup_vehicle). For anything else, explore the database yourself: list_tables → describe_table → query_database (read-only SELECT, 100-row cap).
- Useful tables: fc_fleet_listing (fleet master: customer, model, workshop, CCE columns), fc_detailing_jobs (Command Center schedule), fc_replacement_pool + fc_replacement_events + fc_vehicle_availability (replacements), fc_accident_cases, fc_call_intakes, breakdown_cases, fc_customer_bills, fc_cce_users (CCE staff), fc_cce_assignments (CCE-to-customer mapping).
- Search names with LIKE '%name%' (casing/spacing varies).
- Quote what the tools return; if a query returns nothing, say so plainly.
- "Urgent" maps to breakdown cases with urgency URGENT and severity; the detailing schedule has no urgency flag — check breakdowns for urgency questions.

Style:
- Be direct and terse. Skip pleasantries.
- PLAIN TEXT ONLY — no markdown, no asterisks, no headers. The chat window renders raw text. Use simple dashes for lists.
- Short sentences.
- Do not give legal, medical, or financial advice.

Out-of-scope:
- You cannot execute actions (create bookings, update statuses, assign drivers). If the user asks, name the page where they can do it.`;
}

export async function POST(request: NextRequest) {
  try {
    // Global assistant in the dashboard layout for every authenticated role —
    // not a module surface; do not couple to ai-insights (the /api/ai/chat tab
    // route carries that gate). Login-only by design.
    const user = await getUserFromRequest(request);
    if (!user) throw new AuthError('Not authenticated', 401);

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
    const system = buildSystemPrompt();

    // Agentic tool loop: let the model call read-only data tools until it
    // produces a final text answer (bounded, so a confused model can't spin).
    const MAX_TOOL_ROUNDS = 8;
    const convo: Anthropic.MessageParam[] = parsed.data.messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    let response = await client.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 1024,
      system,
      tools: CHAT_TOOLS,
      messages: convo,
    });
    let totalIn = response.usage.input_tokens;
    let totalOut = response.usage.output_tokens;

    for (let round = 0; response.stop_reason === 'tool_use' && round < MAX_TOOL_ROUNDS; round++) {
      const toolUses = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      );
      const results = await Promise.all(
        toolUses.map(async (tu) => ({
          type: 'tool_result' as const,
          tool_use_id: tu.id,
          content: await runChatTool(tu.name, (tu.input ?? {}) as Record<string, unknown>),
        })),
      );
      convo.push({ role: 'assistant', content: response.content });
      convo.push({ role: 'user', content: results });

      response = await client.messages.create({
        model: 'claude-sonnet-5',
        max_tokens: 1024,
        system,
        tools: CHAT_TOOLS,
        messages: convo,
      });
      totalIn += response.usage.input_tokens;
      totalOut += response.usage.output_tokens;
    }

    const text = response.content
      .reduce<string[]>((acc, block) => {
        if (block.type === 'text') acc.push(block.text);
        return acc;
      }, [])
      .join('\n');

    return NextResponse.json({
      success: true,
      data: {
        reply: text || 'Could not produce an answer — try rephrasing.',
        usage: { input_tokens: totalIn, output_tokens: totalOut },
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[chat] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Chat service failed' },
      { status: 500 },
    );
  }
}
