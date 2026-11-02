/**
 * Thin client for /api/user-preferences. The user is always the session
 * user (server side); callers only choose the key. Throws on HTTP or
 * envelope failure — or after PREFERENCE_TIMEOUT_MS — so callers can surface
 * the error and a hung request cannot stall a write queue forever.
 */

export const PREFERENCE_TIMEOUT_MS = 15_000;
const TIMEOUT_MESSAGE = 'Saving or loading preferences timed out. Try again.';

function isTimeout(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

async function send(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(PREFERENCE_TIMEOUT_MS) });
  } catch (err) {
    if (isTimeout(err)) throw new Error(TIMEOUT_MESSAGE, { cause: err });
    throw err;
  }
}

interface PreferenceEnvelope {
  success?: boolean;
  error?: string;
  data?: { key?: string; value?: unknown };
}

async function readEnvelope(res: Response): Promise<PreferenceEnvelope> {
  const json = (await res.json().catch(() => ({}))) as PreferenceEnvelope;
  if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}

export async function getPreference(key: string): Promise<unknown> {
  const res = await send(`/api/user-preferences?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
  const json = await readEnvelope(res);
  return json.data?.value ?? null;
}

export async function putPreference(key: string, value: unknown): Promise<void> {
  const res = await send('/api/user-preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value }),
  });
  await readEnvelope(res);
}
