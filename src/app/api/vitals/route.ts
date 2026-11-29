import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { VITALS_LOG_TAG, normalisePagePath, surfaceOf, vitalsPayloadSchema } from '@/lib/perf/vitalsPayload';
import { checkRateLimit } from '@/lib/rate-limit';

/**
 * POST /api/vitals — real-user page speed beacon (Core Web Vitals).
 *
 * Public on purpose: phone (/m) and vendor (/v) pages carry no web session
 * cookie, and navigator.sendBeacon cannot add a bearer header. It only writes
 * one validated log line — nothing is stored, nothing is returned — and is
 * size-capped and rate-limited per client IP. Read the numbers with
 * `scripts/web-vitals-summary.ts` over the web server's log.
 */

const MAX_BODY_BYTES = 1024;
/** ~5 metrics per page view → ~120 page views per 15 min per IP. */
const VITALS_LIMIT = { max: 600, windowMs: 15 * 60 * 1000 };

const noContent = () => new NextResponse(null, { status: 204 });

/**
 * Read at most `max` bytes. Content-Length can be absent (chunked), so the
 * stream itself is counted and cancelled past the cap — never buffered whole.
 * Returns null when the body is too big or unreadable.
 */
async function readCapped(request: NextRequest, max: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(request: NextRequest): Promise<Response> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return noContent();

  const limit = await checkRateLimit(`vitals:ip:${getClientIp(request)}`, VITALS_LIMIT);
  if (!limit.allowed) return noContent();

  const raw = await readCapped(request, MAX_BODY_BYTES);
  if (raw === null) return noContent();

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return noContent();
  }
  const parsed = vitalsPayloadSchema.safeParse(json);
  if (!parsed.success) return noContent();

  // Never trust the client's path: re-normalise so no id or plate is logged.
  const v = { ...parsed.data, page: normalisePagePath(parsed.data.page) };
  console.info(`${VITALS_LOG_TAG} ${JSON.stringify({ at: new Date().toISOString(), surface: surfaceOf(v.page), ...v })}`);
  return noContent();
}
