/** POST JSON to a call-intake endpoint; throws the server's error message on failure. */
export async function postIntake<T = unknown>(url: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `${fallback} (HTTP ${res.status})`);
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: string } | null;
  if (!json?.success) throw new Error(json?.error ?? `${fallback} (HTTP ${res.status})`);
  return json.data as T;
}
