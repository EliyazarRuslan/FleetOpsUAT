/** Thin fetch wrapper over the `{ success, data?, error? }` envelope every roster route returns. */

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as ApiEnvelope<T>;
    throw new Error(err.error ?? `Request failed (HTTP ${res.status})`);
  }
  const json = (await res.json().catch(() => ({}))) as ApiEnvelope<T>;
  if (!json.success) throw new Error(json.error ?? 'Request failed');
  return json.data as T;
}

export function jsonInit(method: 'PUT' | 'POST' | 'DELETE', body?: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
