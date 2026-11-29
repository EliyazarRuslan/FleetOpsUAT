/**
 * Outbound HTTP with a deadline.
 *
 * Node's fetch waits as long as the socket stays open, so one slow upstream
 * (LTA, data.gov.sg, Microsoft login, Graph/SharePoint) can hold a request —
 * and the person waiting on it — for minutes. Every server-side call to an
 * outside service goes through here with an explicit budget.
 *
 * - `until: 'body'` (default): the budget covers headers and the whole body.
 * - `until: 'headers'`: the budget stops once headers arrive, so a large file
 *   or a video can keep streaming. Use it only where the body is piped on.
 *
 * A caller's own `signal` still works alongside the deadline.
 */
export type FetchWithTimeoutInit = RequestInit & {
  timeoutMs: number;
  until?: 'body' | 'headers';
};

const TIMEOUT_NAME = 'TimeoutError';

function hostOf(input: string | URL | Request): string {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw).host;
  } catch {
    return 'upstream';
  }
}

function timeoutError(input: string | URL | Request, ms: number): DOMException {
  return new DOMException(`${hostOf(input)} did not answer within ${ms} ms`, TIMEOUT_NAME);
}

export function isFetchTimeout(err: unknown): boolean {
  return err instanceof Error && err.name === TIMEOUT_NAME;
}

export async function fetchWithTimeout(
  input: string | URL | Request,
  init: FetchWithTimeoutInit,
  baseFetch: typeof fetch = globalThis.fetch,
): Promise<Response> {
  const { timeoutMs, until = 'body', signal: callerSignal, ...rest } = init;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(timeoutError(input, timeoutMs)), timeoutMs);
  const signal = callerSignal ? AbortSignal.any([deadline.signal, callerSignal]) : deadline.signal;

  let response: Response;
  try {
    response = await baseFetch(input, { ...rest, signal });
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }

  if (until === 'headers') {
    clearTimeout(timer);
  } else {
    // 'body': the clock keeps running while the caller reads the body — fetch
    // aborts the body stream when the signal fires. Firing after the body is
    // done is a no-op; unref so the timer never holds the process open.
    timer.unref?.();
  }
  return response;
}
