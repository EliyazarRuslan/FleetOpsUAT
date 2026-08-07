import { NextRequest, NextResponse } from 'next/server';
import { verifyMaximoWebhook } from '@/server/integrations/maximo/auth';
import { maximoWoStatusSchema, unwrapMaximoEnvelope } from '@/server/integrations/maximo/schemas';
import { recordInbound, markProcessed, markError } from '@/server/integrations/maximo/messages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IFACE = 'GB_MX_FO_WOSTATUS';

/**
 * Maximo → FleetOps work-order status push (Phase 2 landing zone).
 *
 * WORKORDER.EXTERNALREFID carries the FleetOps record id (set when FleetOps
 * creates the WO through the outbox), so status events correlate back without
 * wonum lookups. Stored durably; domain apply lands with the Phase 2 build —
 * see the asset route for rationale.
 */
export async function POST(request: NextRequest) {
  const auth = verifyMaximoWebhook(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = maximoWoStatusSchema.safeParse(unwrapMaximoEnvelope(body));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid work order payload', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const wo = parsed.data;
  let messageId: number | null = null;
  try {
    const recorded = await recordInbound({
      iface: IFACE,
      externalMsgId: wo.meamsgid ?? null,
      correlationId: wo.externalrefid ?? wo.wonum,
      payload: wo,
    });

    if (recorded.duplicate) {
      return NextResponse.json({ success: true, data: { duplicate: true } }, { status: 200 });
    }

    messageId = recorded.id;
    await markProcessed(messageId);
    return NextResponse.json(
      { success: true, data: { messageId, wonum: wo.wonum, status: wo.status } },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error('[maximo:wo-status] inbound processing failed', error);
    if (messageId !== null) {
      await markError(messageId, error instanceof Error ? error.message : 'Unknown error').catch(
        (markFailure: unknown) => console.error('[maximo:wo-status] markError failed', markFailure),
      );
    }
    return NextResponse.json({ success: false, error: 'Failed to store message' }, { status: 500 });
  }
}
