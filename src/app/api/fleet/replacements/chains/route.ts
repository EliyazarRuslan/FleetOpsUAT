import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { getChainSummaries, getCoverLoads, MAX_CHAIN_SUMMARY_ROOTS } from '@/server/replacements/chain';
import { normalizeRootPlates, type ChainSummary, type CoverLoad } from '@/lib/replacementChain';

/**
 * GET /api/fleet/replacements/chains?roots=SGA1A,SGE5E&covers=SGZ9Z
 *
 * Batched chain history for a page of table rows — one query for every root,
 * so a list can badge "3rd replacement" per row without an N+1. Roots with no
 * recorded hop are simply absent from the response; the UI shows no chip.
 *
 * `covers` is the inverse lookup: every root each listed cover vehicle is
 * currently out for (one query), so a row can badge "Covers 3".
 */

const platesSchema = z
  .string()
  .max(MAX_CHAIN_SUMMARY_ROOTS * 24)
  .transform((raw) => normalizeRootPlates(raw.split(',')))
  .pipe(z.array(z.string()).max(MAX_CHAIN_SUMMARY_ROOTS));

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const params = new URL(request.url).searchParams;
    const roots = platesSchema.safeParse(params.get('roots') ?? '');
    const covers = platesSchema.safeParse(params.get('covers') ?? '');
    if (!roots.success || !covers.success) {
      return NextResponse.json({ success: false, error: 'Invalid roots' }, { status: 400 });
    }
    if (roots.data.length === 0 && covers.data.length === 0) {
      return NextResponse.json({ success: true, data: { chains: {}, loads: {} } });
    }

    const pool = await getReadPool();
    const [summaries, loadMap] = await Promise.all([
      roots.data.length > 0 ? getChainSummaries(pool, roots.data) : new Map<string, ChainSummary>(),
      covers.data.length > 0 ? getCoverLoads(pool, covers.data) : new Map<string, CoverLoad>(),
    ]);

    const chains: Record<string, ChainSummary> = Object.fromEntries(summaries);
    const loads: Record<string, CoverLoad> = Object.fromEntries(loadMap);
    return NextResponse.json({ success: true, data: { chains, loads } });
  } catch (err) {
    console.error('[replacements/chains]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
