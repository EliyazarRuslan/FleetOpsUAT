import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { getChainSummaries, MAX_CHAIN_SUMMARY_ROOTS, type ChainSummary } from '@/server/replacements/chain';
import { normalizeRootPlates } from '@/lib/replacementChain';

/**
 * GET /api/fleet/replacements/chains?roots=SGA1A,SGE5E
 *
 * Batched chain history for a page of table rows — one query for every root,
 * so a list can badge "3rd replacement" per row without an N+1. Roots with no
 * recorded hop are simply absent from the response; the UI shows no chip.
 */

const rootsSchema = z
  .string()
  .max(MAX_CHAIN_SUMMARY_ROOTS * 24)
  .transform((raw) => normalizeRootPlates(raw.split(',')))
  .pipe(z.array(z.string()).max(MAX_CHAIN_SUMMARY_ROOTS));

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const parsed = rootsSchema.safeParse(new URL(request.url).searchParams.get('roots') ?? '');
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid roots' }, { status: 400 });
    }
    if (parsed.data.length === 0) {
      return NextResponse.json({ success: true, data: { chains: {} } });
    }

    const pool = await getReadPool();
    const summaries = await getChainSummaries(pool, parsed.data);

    const chains: Record<string, ChainSummary> = Object.fromEntries(summaries);
    return NextResponse.json({ success: true, data: { chains } });
  } catch (err) {
    console.error('[replacements/chains]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
