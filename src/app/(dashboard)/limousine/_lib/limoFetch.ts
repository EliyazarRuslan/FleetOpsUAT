/**
 * Status-checked JSON reads for the Limousine screens. An HTTP error rejects
 * with the server's `error` text (or the caller's fallback), the same way the
 * screens surfaced it before; a 2xx body is handed back for the caller's own
 * `success`/`data` checks.
 */

export interface ApiEnvelope<T = unknown> {
  success?: boolean;
  error?: string;
  data?: T;
}

async function bodyOf<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

/** The parsed body of a 2xx response; rejects on any other status. */
export async function readCheckedJson<T = ApiEnvelope>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) {
    const failure = await bodyOf<ApiEnvelope>(response);
    throw new Error(failure.error || fallback);
  }
  return bodyOf<T>(response);
}

/** `fetch` + {@link readCheckedJson}. */
export async function fetchCheckedJson<T = ApiEnvelope>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  return readCheckedJson<T>(await fetch(url, init), fallback);
}

/** {@link fetchCheckedJson} that also rejects a `success: false` (or missing) envelope. */
export async function fetchEnvelope<T extends ApiEnvelope>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  const body = await fetchCheckedJson<T>(url, fallback, init);
  if (!body.success) throw new Error(body.error || fallback);
  return body;
}

/** JSON request options for a write. */
export function jsonInit(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', payload?: unknown): RequestInit {
  return payload === undefined
    ? { method }
    : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
}
