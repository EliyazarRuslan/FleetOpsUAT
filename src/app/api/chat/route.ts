import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { AiProviderCallError, runAssistantChat } from '@/server/chatLlm';
import { resolveAiTarget } from '@/server/ai/providerResolver';
import { assistantSqlToolEnabled } from '@/server/chatTools';

import { TENANT } from '@/lib/tenant';
const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(40),
});

/** Data-discovery guidance; the SQL tools are only described when the kill switch leaves them on. */
function dataDiscoveryRules(): string {
  if (!assistantSqlToolEnabled()) {
    return '- Use the fast-path tools (get_detailing_jobs, get_open_breakdowns, get_fleet_summary, lookup_vehicle). If they cannot answer, say the data is not available in chat and name the page where the user can find it.';
  }
  return `- Fast paths first (get_detailing_jobs, get_open_breakdowns, get_fleet_summary, lookup_vehicle). For anything else, explore the database yourself: list_tables → describe_table → query_database (read-only SELECT, 100-row cap).
- Useful tables: fc_fleet_listing (fleet master: customer, model, workshop, CCE columns), fc_detailing_jobs (Command Center schedule), fc_replacement_pool + fc_replacement_events + fc_vehicle_availability (replacements), fc_accident_cases, fc_call_intakes, breakdown_cases, fc_customer_bills, fc_cce_users (CCE staff), fc_cce_assignments (CCE-to-customer mapping).`;
}

function buildSystemPrompt(): string {
  const now = new Date();
  const sgDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' }); // YYYY-MM-DD
  const sgDay = now.toLocaleDateString('en-SG', { weekday: 'long', timeZone: 'Asia/Singapore' });
  return `You are the FleetOps assistant, an AI helper embedded in the ${TENANT.tradingName} (${TENANT.code}) ${TENANT.productName} Command Center — an internal operations platform used by dispatchers, traffic controllers, workshop staff, recovery teams, inspectors, rental officers, and managers.

Today is ${sgDay}, ${sgDate} (Asia/Singapore). Resolve relative dates like "today" and "tomorrow" from this before calling tools.

Scope of help:
- Answer questions about live operations using your tools: the Command Center job schedule (get_detailing_jobs), open breakdown/recovery cases with urgency (get_open_breakdowns), fleet utilization (get_fleet_summary), and single-vehicle lookups (lookup_vehicle).
- Explain platform features and how to navigate the app (Command Center, Fleet, Vehicle Availability & Replacement, Accident, Customers, Workshop, Wash Jobs, Recoveries, Traffic, Analytics, Settings).
- Provide concise operational guidance and best practices.

Data rules:
- ALWAYS use a tool when the question involves live jobs, schedules, breakdowns, vehicles, staff assignments, rentals, bills, accidents, or utilization — never guess or invent plates, jobs, or numbers.
${dataDiscoveryRules()}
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

    const resolved = await resolveAiTarget('ops_assistant');
    if (resolved.kind === 'unconfigured') {
      return NextResponse.json(
        { success: false, error: 'Chat service not configured' },
        { status: 503 },
      );
    }
    if (resolved.kind === 'assignment-error') {
      // An explicit assignment that cannot be used never falls back to env.
      const name = resolved.providerName ? ` "${resolved.providerName}"` : '';
      return NextResponse.json(
        {
          success: false,
          error: `The Operations Assistant's AI provider${name} cannot be used: ${resolved.problem} Ask an administrator to check Settings → AI Providers.`,
        },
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

    const { reply, usage } = await runAssistantChat(
      { system: buildSystemPrompt(), messages: parsed.data.messages },
      resolved.target,
    );

    return NextResponse.json({
      success: true,
      data: { reply, usage },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof AiProviderCallError) {
      // Already logged (redacted) by chatLlm; no retry against env or another provider.
      return NextResponse.json({ success: false, error: error.message }, { status: 502 });
    }
    console.error('[chat] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Chat service failed' },
      { status: 500 },
    );
  }
}
