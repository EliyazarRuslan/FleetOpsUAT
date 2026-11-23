import { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import { verifyCostingFeedKey } from '@/server/integrations/costing/auth';
import { loadCostingFeed } from '@/server/integrations/costing/feed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const RATE_LIMIT = { max: 30, windowMs: 60_000 };

/**
 * Read-only vehicle availability + customer feed for the GBCR Costing Portal.
 * Machine-to-machine: protected by the shared integration key only.
 * The payload carries customer contact data — never log it.
 */
export async function GET(request: NextRequest) {
  const auth = verifyCostingFeedKey(request);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status, headers: NO_STORE },
    );
  }

  const limit = await checkRateLimit('costing-feed', RATE_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests' },
      { status: 429, headers: NO_STORE },
    );
  }

  try {
    const data = await loadCostingFeed(await getReadPool(), new Date());
    return NextResponse.json({ success: true, data }, { status: 200, headers: NO_STORE });
  } catch (error: unknown) {
    console.error(`[costing-feed] ${error instanceof Error ? error.message : 'unknown error'}`);
    return NextResponse.json(
      { success: false, error: 'Feed unavailable' },
      { status: 500, headers: NO_STORE },
    );
  }
}
