/** POST JSON to a FleetOps route and unwrap the `{ success, data, error }` envelope. */
export async function postJson<T>(url: string, body: unknown, fallbackError: string): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || fallbackError);
  }
  const json = await res.json();
  if (!json.success) throw new Error(json.error || fallbackError);
  return json.data as T;
}
