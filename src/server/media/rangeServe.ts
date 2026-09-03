/**
 * HTTP Range streaming for video attachments.
 *
 * The buffered media routes (`/api/media/*`, `/api/uploads/[id]`) read the
 * whole file and answer 200 — fine for photos, fatal for video: Safari/iOS
 * refuse to play without 206 partial responses and Chrome cannot seek.
 * Videos route through here instead: local files stream the requested byte
 * range from disk; SharePoint-backed files forward the Range header to Graph
 * and stream the upstream body without buffering.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { openDriveItemContent } from '@/server/sharepoint/client';

export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Parse a single `bytes=` range against a known size. Returns null when the
 * header is absent (serve whole file), 'unsatisfiable' when it cannot be met.
 * Multi-range requests fall back to the first range — browsers never send them for media.
 */
export function parseRange(header: string | null | undefined, size: number): ByteRange | null | 'unsatisfiable' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)\s*(?:,|$)/.exec(header.trim());
  if (!m) return 'unsatisfiable';
  const [, startRaw, endRaw] = m;
  if (startRaw === '' && endRaw === '') return 'unsatisfiable';
  if (size <= 0) return 'unsatisfiable';
  if (startRaw === '') {
    // Suffix range: last N bytes.
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  const start = Number(startRaw);
  const end = endRaw === '' ? size - 1 : Math.min(Number(endRaw), size - 1);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return 'unsatisfiable';
  return { start, end };
}

function baseHeaders(contentType: string): Record<string, string> {
  return {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  };
}

function unsatisfiable(size: number, contentType: string): Response {
  return new Response(null, {
    status: 416,
    headers: { ...baseHeaders(contentType), 'Content-Range': `bytes */${size}` },
  });
}

/**
 * Stream a file from local disk honouring `Range`. Resolves null when the
 * file does not exist so the caller can fall through / 404.
 */
export async function streamLocalFile(
  fullPath: string,
  contentType: string,
  rangeHeader: string | null | undefined,
  method: string = 'GET',
): Promise<Response | null> {
  let size: number;
  try {
    const st = await stat(fullPath);
    if (!st.isFile()) return null;
    size = st.size;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw err;
  }
  const range = parseRange(rangeHeader, size);
  if (range === 'unsatisfiable') return unsatisfiable(size, contentType);

  const headers = baseHeaders(contentType);
  const status = range ? 206 : 200;
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  headers['Content-Length'] = String(end - start + 1);
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  if (method === 'HEAD') return new Response(null, { status, headers });

  const nodeStream = createReadStream(fullPath, { start, end });
  const body = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
  return new Response(body, { status, headers });
}

const PASS_THROUGH = ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'] as const;

/**
 * Stream a SharePoint drive item, forwarding the client's Range header to the
 * Graph content download and relaying its 200/206 response body.
 */
export async function streamSharePointFile(
  driveItemId: string,
  contentType: string,
  rangeHeader: string | null | undefined,
  method: string = 'GET',
): Promise<Response> {
  const upstream = await openDriveItemContent(driveItemId, rangeHeader ?? null);
  const headers = baseHeaders(contentType);
  for (const h of PASS_THROUGH) {
    const v = upstream.headers.get(h);
    if (v) headers[h] = v;
  }
  if (method === 'HEAD') {
    await upstream.body?.cancel().catch(() => undefined);
    return new Response(null, { status: upstream.status, headers });
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
