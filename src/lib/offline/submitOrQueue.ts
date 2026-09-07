/**
 * Send a mobile form write now, or park it in the offline queue (Module G).
 *
 * The one place that decides "network or queue" for JSON submits, so every
 * form behaves the same on a dead link:
 *
 *  - `navigator.onLine === false`      → queue, no network attempt
 *  - fetch throws (`TypeError`)        → queue   ("connected" but no data)
 *  - our timeout fires (`TimeoutError`) → queue   (link is up but useless)
 *  - HTTP 2xx                          → `{ status: 'sent', data }`
 *  - any other HTTP status             → throws `MobileApiError` unchanged,
 *                                         so 409 "already submitted" locks and
 *                                         422 validation errors still surface.
 *
 * The queue item's `id` MUST be the payload's client id (`clientReportId`,
 * `clientClaimId`, …) — the server dedupes on it, so a replay after a
 * response that got lost on the way back is harmless (409 → dropped).
 *
 * Photos are not sent through here; see `src/lib/mobile/photoUpload.ts`.
 */

import { isOfflineError, mobileRequest } from '@/lib/mobile/client';
import { enqueue } from './queue';

export interface SubmitOrQueueInput {
  /** Stable client-generated id. Becomes the queue item id; server dedupes on it. */
  id: string;
  /** Endpoint, e.g. `/api/mobile/customer-claims`. */
  url: string;
  /** Defaults to `POST`. */
  method?: 'POST' | 'PUT' | 'PATCH';
  /** JSON-serialisable payload. */
  body: unknown;
  /** Logical kind shown by the queue UI, e.g. `breakdown-report`. */
  kind: string;
  /** Override the default request timeout (ms). */
  timeoutMs?: number;
}

export type SubmitOutcome<T> = { status: 'sent'; data: T } | { status: 'queued' };

/** True when the browser reports no connection. (It can also be wrong the other way — hence the error handling below.) */
export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function submitOrQueue<T = unknown>(input: SubmitOrQueueInput): Promise<SubmitOutcome<T>> {
  const { id, url, method = 'POST', body, kind, timeoutMs } = input;

  const queueIt = async (): Promise<SubmitOutcome<T>> => {
    await enqueue({ id, url, method, kind, body, createdAt: Date.now() });
    return { status: 'queued' };
  };

  if (isBrowserOffline()) return queueIt();

  try {
    const data = await mobileRequest<T>(url, { method, body, timeoutMs });
    return { status: 'sent', data };
  } catch (err) {
    if (isOfflineError(err)) return queueIt();
    throw err;
  }
}
