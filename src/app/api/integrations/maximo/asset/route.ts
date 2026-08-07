import { NextRequest, NextResponse } from 'next/server';
import { verifyMaximoWebhook } from '@/server/integrations/maximo/auth';
import { maximoAssetSchema, unwrapMaximoEnvelope } from '@/server/integrations/maximo/schemas';
import { recordInbound, markProcessed, markError } from '@/server/integrations/maximo/messages';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IFACE = 'GB_MX_FO_ASSET';

/**
 * Maximo → FleetOps asset push (Phase 2 landing zone).
 *
 * Receives JSON events from the Maximo publish channel cloned off the Pitstop
 * MX_PS_ASSET channel. Messages are authenticated, validated, and stored
 * durably in fc_integration_messages (deduped on meamsgid). Domain apply —
 * cascading into the dual vehicle master — intentionally ships with the Phase 2
 * build after the outbox/reconciliation design (INTEGRATION_AUDIT_REPORT.md C1)
 * is signed off; until then Fabric sync remains the vehicle-master authority.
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

  const parsed = maximoAssetSchema.safeParse(unwrapMaximoEnvelope(body));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid asset payload', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const asset = parsed.data;
  let messageId: number | null = null;
  try {
    const recorded = await recordInbound({
      iface: IFACE,
      externalMsgId: asset.meamsgid ?? null,
      correlationId: asset.assetnum,
      payload: asset,
    });

    if (recorded.duplicate) {
      // Redelivery of an already-stored message — acknowledge so Maximo's
      // sequential queue keeps draining instead of retrying forever.
      return NextResponse.json({ success: true, data: { duplicate: true } }, { status: 200 });
    }

    messageId = recorded.id;
    await markProcessed(messageId);
    return NextResponse.json(
      { success: true, data: { messageId, assetnum: asset.assetnum } },
      { status: 200 },
    );
  } catch (error: unknown) {
    console.error('[maximo:asset] inbound processing failed', error);
    if (messageId !== null) {
      await markError(messageId, error instanceof Error ? error.message : 'Unknown error').catch(
        (markFailure: unknown) => console.error('[maximo:asset] markError failed', markFailure),
      );
    }
    return NextResponse.json({ success: false, error: 'Failed to store message' }, { status: 500 });
  }
}
