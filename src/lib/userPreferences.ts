/**
 * Thin client for /api/user-preferences. The user is always the session
 * user (server side); callers only choose the key. Throws on HTTP or
 * envelope failure so callers can surface the error.
 */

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
  const res = await fetch(`/api/user-preferences?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
  const json = await readEnvelope(res);
  return json.data?.value ?? null;
}

export async function putPreference(key: string, value: unknown): Promise<void> {
  const res = await fetch('/api/user-preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value }),
  });
  await readEnvelope(res);
}
