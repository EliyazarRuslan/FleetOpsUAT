// Limousine → Maximo invoice switches. Server only: these read private env
// vars, on every call (no caching), so a restart with new values is enough.
//
//   LIMO_MX_INVOICE_MODE        off (default) | mock | live
//   LIMO_MX_INVOICE_URL         https://<maximo>/maximomif/oslc/script/GB_FLEETOPS_LIMOBILL
//   LIMO_MX_INVOICE_USER        Maximo integration user
//   LIMO_MX_INVOICE_PASSWORD    its password (never logged, never sent to the browser)
//   LIMO_MX_INVOICE_TIMEOUT_MS  per call, default 90000 (Maximo takes 10–40 s)

export type LimoInvoiceMode = 'off' | 'mock' | 'live';

export const DEFAULT_TIMEOUT_MS = 90_000;
const MIN_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 300_000;

export interface LimoInvoiceEndpoint {
  url: string;
  /** Value of the MAXAUTH header: base64("user:password"). */
  maxAuth: string;
  timeoutMs: number;
}

export function limoInvoiceMode(): LimoInvoiceMode {
  const raw = (process.env.LIMO_MX_INVOICE_MODE ?? '').trim().toLowerCase();
  return raw === 'mock' || raw === 'live' ? raw : 'off';
}

function timeoutMs(): number {
  const raw = Number((process.env.LIMO_MX_INVOICE_TIMEOUT_MS ?? '').trim());
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(raw)));
}

/** An https URL with no embedded credentials, or null. */
function safeUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The Maximo endpoint, or null (with the reason) when live mode is not fully configured. */
export function limoInvoiceEndpoint(): { endpoint: LimoInvoiceEndpoint } | { endpoint: null; reason: string } {
  const url = safeUrl((process.env.LIMO_MX_INVOICE_URL ?? '').trim());
  if (!url) return { endpoint: null, reason: 'LIMO_MX_INVOICE_URL is missing or is not an https address' };
  const user = (process.env.LIMO_MX_INVOICE_USER ?? '').trim();
  const password = process.env.LIMO_MX_INVOICE_PASSWORD ?? '';
  if (!user || !password) return { endpoint: null, reason: 'LIMO_MX_INVOICE_USER / LIMO_MX_INVOICE_PASSWORD are not set' };
  return { endpoint: { url, maxAuth: Buffer.from(`${user}:${password}`, 'utf8').toString('base64'), timeoutMs: timeoutMs() } };
}
