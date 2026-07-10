/**
 * Client helpers for the Field Claims review mutations (Module F, Layer 3).
 */

export interface PromoteResponse {
  success: boolean;
  data?: { chargeId: string };
  error?: string;
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  let json: T & { success?: boolean; error?: string };
  try {
    json = (await res.json()) as T & { success?: boolean; error?: string };
  } catch {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.ok || json.success === false) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}
